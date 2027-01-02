"""What a showroom does in the app: answer garages, and say when an ordered part is ready.

A showroom sees the car and the garage. It never sees the customer: no name, phone or number plate.
"""

from datetime import date
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.notifications.services import notify_user

from .car_parts import _open_part, _show_date, _tell_customer, save_date
from .car_showrooms import visible_showrooms
from .logistics import mechanic_workshop_coords
from .models import (
    Booking,
    BookingLegAssignment,
    CarPart,
    CarPartAsk,
    CarPartQuote,
    CarShowroom,
    CarShowroomStaff,
)

APPROVED = CarShowroomStaff.ApprovalStatus.APPROVED
Ask = CarPartAsk.Status


def staff_of(user) -> CarShowroomStaff | None:
    return CarShowroomStaff.active.select_related("showroom", "user").filter(user=user).first()


def approved_showroom(user) -> CarShowroom:
    staff = staff_of(user)
    if not staff or staff.approval_status != APPROVED:
        raise PermissionError("An admin has to approve your showroom first")
    return staff.showroom


def _tell_staff(showroom: CarShowroom | None, event: str, title: str, body: str) -> None:
    if not showroom:
        return
    for staff in showroom.staff.filter(is_deleted=False, approval_status=APPROVED).select_related("user"):
        notify_user(staff.user, title=title, body=body, data={"event": event, "screen": "showroom"})


def _tell_garage(part: CarPart, event: str, title: str, body: str) -> None:
    if part.booking.mechanic_id:
        notify_user(
            part.booking.mechanic.user,
            title=title,
            body=f"{part.booking.booking_number}: {body}",
            data={"booking_id": part.booking_id, "event": event, "screen": "work-approval"},
        )


# ------------------------------------------------------------------ the garage asks


@transaction.atomic
def ask_showrooms(booking: Booking, user, part_id: int, showroom_ids: list[int]) -> None:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ASKING:
        raise ValueError("This part is already ordered")
    places = list(
        visible_showrooms(booking)
        .filter(pk__in=showroom_ids, staff__approval_status=APPROVED, staff__is_deleted=False)
        .distinct()
    )
    if not places or len(places) != len(set(showroom_ids)):
        raise ValueError("Choose showrooms that reply in the app")
    car = booking.car
    for place in places:
        _ask, new = CarPartAsk.objects.get_or_create(
            part=part, showroom=place, defaults={"created_by": user}
        )
        if new:
            _tell_staff(
                place, "part_asked", "A garage needs a part",
                f"{part.name} x{part.quantity} for {car.brand} {car.model} {car.year}. Reply with your price.",
            )


# ------------------------------------------------------------------ the showroom answers


def _ask_for(user, ask_id: int) -> CarPartAsk:
    showroom = approved_showroom(user)
    ask = (
        CarPartAsk.active.select_for_update(of=("self",))
        .select_related("part__booking__mechanic__user", "part__booking__customer", "quote", "showroom")
        .filter(pk=ask_id, showroom=showroom)
        .first()
    )
    if not ask:
        raise LookupError("Request not found")
    part = ask.part
    if (
        part.is_deleted
        or part.status != CarPart.Status.ASKING
        or ask.status == Ask.CLOSED
        or (ask.quote_id and part.listed_quote_id == ask.quote_id)
    ):
        raise ValueError("The garage has already decided. This answer can no longer be changed.")
    return ask


@transaction.atomic
def answer(user, ask_id: int, *, price: Decimal, kind: str, ready_on: date | None, note: str) -> CarPartAsk:
    ask = _ask_for(user, ask_id)
    part, place = ask.part, ask.showroom
    if ready_on and ready_on < timezone.localdate():
        raise ValueError("Choose today or a later date")
    values = {"price": price, "kind": kind, "ready_on": ready_on, "note": note, "is_deleted": False}
    if ask.quote_id:
        CarPartQuote.objects.filter(pk=ask.quote_id).update(**values)
    else:
        ask.quote = CarPartQuote.objects.create(
            part=part, place=place, showroom=place.name, phone=place.phone, created_by=user, **values
        )
    ask.status = Ask.ANSWERED
    ask.answered_at = timezone.now()
    ask.save(update_fields=["quote", "status", "answered_at", "updated_at"])
    if not part.chosen_quote_id:
        part.chosen_quote_id = ask.quote_id
        part.save(update_fields=["chosen_quote", "updated_at"])
    when = f"comes {_show_date(ready_on)}" if ready_on else "in stock"
    _tell_garage(part, "part_answered", "Showroom replied", f"{place.name}: {part.name} ₹{price}, {when}.")
    return ask


@transaction.atomic
def no_stock(user, ask_id: int) -> CarPartAsk:
    ask = _ask_for(user, ask_id)
    part = ask.part
    if ask.quote_id:
        quote_id = ask.quote_id
        ask.quote = None
        if part.chosen_quote_id == quote_id:
            part.chosen_quote = None
            part.save(update_fields=["chosen_quote", "updated_at"])
        CarPartQuote.objects.filter(pk=quote_id).update(is_deleted=True)
    ask.status = Ask.NO_STOCK
    ask.answered_at = timezone.now()
    ask.save(update_fields=["quote", "status", "answered_at", "updated_at"])
    _tell_garage(part, "part_answered", "Showroom replied", f"{ask.showroom.name} does not have {part.name}.")
    return ask


# ------------------------------------------------------------------ orders


def orders_of(showroom: CarShowroom):
    return CarPart.active.filter(
        listed_quote__place=showroom, ordered_at__isnull=False, booking__is_deleted=False
    ).select_related("booking__mechanic__user", "booking__car", "booking__customer", "listed_quote", "run")


def _order(user, part_id: int) -> CarPart:
    part = orders_of(approved_showroom(user)).select_for_update(of=("self",)).filter(pk=part_id).first()
    if not part:
        raise LookupError("Order not found")
    return part


@transaction.atomic
def mark_ready(user, part_id: int) -> CarPart:
    part = _order(user, part_id)
    if part.status != CarPart.Status.ORDERED:
        raise ValueError("This order is not open")
    if part.ready_at:
        raise ValueError("You already said that this part is ready")
    part.ready_at = timezone.now()
    part.save(update_fields=["ready_at", "updated_at"])
    place = part.listed_quote.showroom
    if part.listed_collect_by == CarPart.Collect.DELIVERY:
        _tell_garage(part, "part_ready", "Part sent", f"{place} sent {part.name} to you.")
        return part
    _tell_garage(part, "part_ready", "Part is ready", f"{part.name} can be collected from {place}.")
    if part.listed_collect_by == CarPart.Collect.CUSTOMER:
        _tell_customer(
            part.booking, "part_ready", "Your part is ready",
            f"{part.name} can be collected from {place}. Pay ₹{part.listed_quote.price * part.quantity} there.",
        )
    elif part.run and part.run.status in (
        BookingLegAssignment.Status.PENDING, BookingLegAssignment.Status.ACTIVE
    ):
        notify_user(
            part.run.assigned_user,
            title="Part is ready",
            body=f"{part.name} can be collected from {place}.",
            data={"booking_id": part.booking_id, "event": "part_ready", "screen": "booking"},
        )
    return part


@transaction.atomic
def move_date(user, part_id: int, expected_on: date) -> CarPart:
    part = _order(user, part_id)
    if part.status != CarPart.Status.ORDERED or part.ready_at:
        raise ValueError("This order is not waiting any more")
    if expected_on < timezone.localdate():
        raise ValueError("Choose today or a later date")
    if expected_on != part.expected_on:
        save_date(part, expected_on)
        _tell_garage(
            part, "part_date_changed", "New date from the showroom",
            f"{part.name} is now expected on {_show_date(expected_on)}.",
        )
    return part


@transaction.atomic
def add_bill(user, part_id: int, photo, bill_number: str) -> CarPart:
    part = _order(user, part_id)
    if part.status == CarPart.Status.CANCELLED:
        raise ValueError("This order was cancelled")
    if photo:
        part.bill_photo = photo
    if bill_number:
        part.bill_number = bill_number
    part.save(update_fields=["bill_photo", "bill_number", "updated_at"])
    return part


def tell_showroom_ordered(part: CarPart) -> None:
    """The chosen showroom gets the order. The others learn that they need not wait."""
    place_id = part.listed_quote.place_id
    for ask in part.asks.exclude(status=Ask.CLOSED).select_related("showroom"):
        if ask.showroom_id != place_id:
            CarPartAsk.objects.filter(pk=ask.pk).update(status=Ask.CLOSED)
            _tell_staff(ask.showroom, "part_lost", "Garage chose another showroom", f"{part.name} is no longer needed.")
    who = {
        CarPart.Collect.GARAGE: "The garage collects it.",
        CarPart.Collect.CUSTOMER: "The car owner collects it and pays you.",
        CarPart.Collect.DELIVERY: "Please deliver it to the garage.",
    }[part.listed_collect_by]
    _tell_staff(
        part.listed_quote.place, "part_ordered", "New order",
        f"{part.name} x{part.quantity}, ₹{part.listed_quote.price} each. {who}",
    )


def tell_showroom_cancelled(part: CarPart) -> None:
    part.asks.filter(status__in=(Ask.WAITING, Ask.ANSWERED)).update(status=Ask.CLOSED)
    if part.status == CarPart.Status.ORDERED and part.listed_quote and part.listed_quote.place:
        _tell_staff(part.listed_quote.place, "order_cancelled", "Order cancelled", f"{part.name} is no longer needed.")


# ------------------------------------------------------------------ what the showroom sees


def part_for_showroom(part: CarPart) -> dict:
    booking, car = part.booking, part.booking.car
    garage = booking.mechanic
    at = mechanic_workshop_coords(garage) if garage else None
    return {
        "part": part.id,
        "name": part.name,
        "part_number": part.part_number,
        "quantity": part.quantity,
        "has_photo": bool(part.photo),
        "reference": booking.booking_number,
        "car": f"{car.brand} {car.model} {car.variant}".strip(),
        "year": car.year,
        "fuel": car.get_fuel_type_display(),
        "vin": car.vin,
        "garage": {
            "name": (garage.upi_display_name or garage.user.full_name) if garage else "",
            "phone": (garage.user.phone or "") if garage else "",
            "lat": at[0] if at else None,
            "lng": at[1] if at else None,
        },
    }


def ask_for_showroom(ask: CarPartAsk) -> dict:
    quote = ask.quote
    part = ask.part
    open_now = ask.status != Ask.CLOSED and part.status == CarPart.Status.ASKING and not part.is_deleted
    return {
        "id": ask.id,
        "status": ask.status,
        "asked_at": ask.created_at,
        "can_change": open_now and not (quote and part.listed_quote_id == quote.id),
        "answer": (
            {"price": str(quote.price), "kind": quote.kind, "ready_on": quote.ready_on, "note": quote.note}
            if quote
            else None
        ),
        **part_for_showroom(part),
    }


def order_for_showroom(part: CarPart) -> dict:
    quote = part.listed_quote
    return {
        "status": part.status,
        "ready": part.ready_at is not None,
        "price": str(quote.price),
        "total": str(quote.price * part.quantity),
        "collect_by": part.listed_collect_by,
        "collector": part.run.assigned_user.full_name if part.run and part.run.status == "active" else "",
        "ordered_at": part.ordered_at,
        "expected_on": part.expected_on,
        "bill_number": part.bill_number,
        "has_bill_photo": bool(part.bill_photo),
        **part_for_showroom(part),
    }
