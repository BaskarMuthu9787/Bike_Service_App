"""Parts a garage buys from showrooms by phone, for car jobs only.

The garage writes down each showroom's answer, picks one, and puts the part on the repair
list. After the customer agrees it orders the part, and the job waits until it arrives.
"""

from datetime import date
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.notifications.services import notify_user

from .access import can_submit_estimate
from .models import Booking, BookingRepairOption, CarPart, CarPartQuote

OPEN_STATUSES = (Booking.Status.IN_SERVICE, Booking.Status.AWAITING_REPAIR_APPROVAL)
APPROVED = BookingRepairOption.Decision.APPROVED


def price_before_gst(quote: CarPartQuote) -> Decimal:
    """Showrooms quote with GST. Our bill adds GST itself, so it must not be taxed twice."""
    rate = 1 + Decimal(str(settings.GST_PERCENT)) / 100
    return (quote.price / rate).quantize(Decimal("0.01"))


def _show_date(day: date) -> str:
    return f"{day.day} {day:%b %Y}"


def _approved(part: CarPart) -> bool:
    option = part.repair_option
    return bool(option and not option.is_deleted and option.customer_decision == APPROVED)


def check_garage(booking: Booking, user) -> None:
    if booking.vertical != Booking.Vertical.CAR:
        raise ValueError("Showroom parts are only for car jobs")
    if not can_submit_estimate(user, booking):
        raise PermissionError("Only the garage owner can manage parts")


def _open_part(booking: Booking, user, part_id: int) -> CarPart:
    check_garage(booking, user)
    part = (
        CarPart.active.select_for_update(of=("self",))
        .select_related("repair_option", "chosen_quote", "listed_quote")
        .filter(pk=part_id, booking=booking)
        .first()
    )
    if not part:
        raise ValueError("Part not found")
    if booking.status not in OPEN_STATUSES or booking.cancellation_return_pending:
        raise ValueError("Parts can be changed only while the car is being checked or repaired")
    return part


@transaction.atomic
def add_part(booking: Booking, user, *, name: str, part_number: str = "", quantity: int = 1) -> CarPart:
    check_garage(booking, user)
    if booking.status not in OPEN_STATUSES or booking.cancellation_return_pending:
        raise ValueError("Add parts after the car is in service")
    return CarPart.objects.create(
        booking=booking, name=name, part_number=part_number, quantity=quantity, created_by=user
    )


@transaction.atomic
def remove_part(booking: Booking, user, part_id: int) -> None:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ASKING:
        raise ValueError("This part is already ordered")
    if part.repair_option_id and part.repair_option.customer_decision != BookingRepairOption.Decision.DEFERRED:
        raise ValueError("This part is on the repair list. Send a new list without it first.")
    part.soft_delete(user)


@transaction.atomic
def add_quote(booking: Booking, user, part_id: int, **quote) -> CarPart:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ASKING:
        raise ValueError("This part is already ordered")
    saved = CarPartQuote.objects.create(part=part, created_by=user, **quote)
    if not part.chosen_quote_id:
        part.chosen_quote = saved
        part.save(update_fields=["chosen_quote", "updated_at"])
    return part


@transaction.atomic
def choose_quote(booking: Booking, user, part_id: int, quote_id: int) -> CarPart:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ASKING:
        raise ValueError("This part is already ordered")
    quote = part.quotes.filter(pk=quote_id, is_deleted=False).first()
    if not quote:
        raise ValueError("Price not found")
    part.chosen_quote = quote
    part.save(update_fields=["chosen_quote", "updated_at"])
    return part


def _tell_customer(booking: Booking, event: str, title: str, body: str) -> None:
    notify_user(
        booking.customer,
        title=title,
        body=f"{booking.booking_number}: {body}",
        data={
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "event": event,
            "screen": "booking",
        },
    )


def _check_agreed(part: CarPart) -> None:
    if not _approved(part):
        raise ValueError("The customer has to approve this part first. Send it in the repair list.")
    if part.chosen_quote_id != part.listed_quote_id:
        raise ValueError("You chose another price after the customer approved. Send the repair list again.")


@transaction.atomic
def order_part(booking: Booking, user, part_id: int, expected_on: date | None = None) -> CarPart:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ASKING:
        raise ValueError("This part is already ordered")
    if booking.status != Booking.Status.IN_SERVICE:
        raise ValueError("Wait for the customer's answer to the repair list")
    _check_agreed(part)
    part.expected_on = expected_on or part.listed_quote.ready_on
    if part.expected_on and part.expected_on < timezone.localdate():
        raise ValueError("The date the part will come is in the past. Choose a new date.")
    part.status = CarPart.Status.ORDERED
    part.ordered_at = timezone.now()
    part.save(update_fields=["status", "expected_on", "ordered_at", "updated_at"])
    when = f" It should come by {_show_date(part.expected_on)}." if part.expected_on else ""
    _tell_customer(booking, "part_ordered", "Part ordered", f"{part.name} is ordered from the showroom.{when}")
    return part


@transaction.atomic
def change_date(booking: Booking, user, part_id: int, expected_on: date) -> CarPart:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ORDERED:
        raise ValueError("This part is not on the way")
    if expected_on < timezone.localdate():
        raise ValueError("Choose today or a later date")
    if expected_on != part.expected_on:
        part.expected_on = expected_on
        part.save(update_fields=["expected_on", "updated_at"])
        _tell_customer(
            booking, "part_date_changed", "New date for your part",
            f"{part.name} is now expected on {_show_date(expected_on)}.",
        )
    return part


@transaction.atomic
def part_arrived(booking: Booking, user, part_id: int, bill_number: str = "") -> CarPart:
    """Also for a part bought over the counter without ordering it first."""
    part = _open_part(booking, user, part_id)
    if part.status not in (CarPart.Status.ASKING, CarPart.Status.ORDERED):
        raise ValueError("This part has already arrived")
    _check_agreed(part)
    part.status = CarPart.Status.ARRIVED
    part.arrived_at = timezone.now()
    part.bill_number = bill_number
    part.save(update_fields=["status", "arrived_at", "bill_number", "updated_at"])
    _tell_customer(booking, "part_arrived", "Part arrived", f"{part.name} reached the garage. The repair goes on.")
    return part


# ------------------------------------------------------------ used by the repair list and the job


def take_parts_off_list(booking: Booking) -> None:
    booking.car_parts.filter(is_deleted=False).update(repair_option=None, listed_quote=None)


def put_parts_on_list(booking: Booking, option: BookingRepairOption, part_ids: list[int]) -> None:
    """The price comes from the saved quote, never from the browser."""
    for part_id in dict.fromkeys(part_ids):
        part = booking.car_parts.select_related("chosen_quote").filter(
            pk=part_id, is_deleted=False, repair_option=None
        ).exclude(status=CarPart.Status.CANCELLED).first()
        if not part:
            raise ValueError("A part was not found, or it is in two jobs")
        if not part.chosen_quote:
            raise ValueError(f"Add a showroom price for {part.name} first")
        part.repair_option = option
        part.listed_quote = part.chosen_quote
        part.save(update_fields=["repair_option", "listed_quote", "updated_at"])
        option.parts_amount += price_before_gst(part.chosen_quote) * part.quantity
    if part_ids:
        option.save(update_fields=["parts_amount", "updated_at"])


def assert_ordered_parts_listed(booking: Booking) -> None:
    left_out = booking.car_parts.filter(
        is_deleted=False,
        repair_option=None,
        status__in=(CarPart.Status.ORDERED, CarPart.Status.ARRIVED),
    ).first()
    if left_out:
        raise ValueError(f"{left_out.name} is already ordered. Keep it in the repair list.")


def _approved_parts(booking: Booking):
    return booking.car_parts.filter(
        is_deleted=False, repair_option__is_deleted=False, repair_option__customer_decision=APPROVED
    ).exclude(status=CarPart.Status.CANCELLED)


def assert_parts_arrived(booking: Booking) -> None:
    if booking.vertical != Booking.Vertical.CAR:
        return
    missing = _approved_parts(booking).exclude(status=CarPart.Status.ARRIVED).first()
    if missing:
        raise ValueError(f"{missing.name} has not arrived yet. Mark it as arrived first.")


def cancel_ordered_parts(booking: Booking) -> None:
    """The booking is off: the garage has to tell the showroom."""
    if booking.vertical != Booking.Vertical.CAR:
        return
    names = list(
        booking.car_parts.filter(is_deleted=False, status=CarPart.Status.ORDERED).values_list("name", flat=True)
    )
    booking.car_parts.filter(
        is_deleted=False, status__in=(CarPart.Status.ASKING, CarPart.Status.ORDERED)
    ).update(status=CarPart.Status.CANCELLED)
    if names and booking.mechanic_id:
        notify_user(
            booking.mechanic.user,
            title="Cancel the ordered parts",
            body=f"{booking.booking_number} was cancelled. Tell the showroom about: {', '.join(names)}.",
            data={"booking_id": booking.id, "event": "parts_to_cancel", "screen": "booking"},
        )


def bill_description(part: CarPart) -> str:
    detail = part.listed_quote.get_kind_display().lower()
    if part.part_number:
        detail += f", no. {part.part_number}"
    return f"{part.name} ({detail})"


def bill_lines(option: BookingRepairOption) -> list[dict]:
    """One bill line for each showroom part of an approved job."""
    lines = []
    for part in option.car_parts.filter(is_deleted=False, listed_quote__isnull=False).select_related("listed_quote"):
        unit = price_before_gst(part.listed_quote)
        lines.append(
            {
                "item_type": "part",
                "description": bill_description(part),
                "quantity": part.quantity,
                "unit_price": unit,
                "total_price": unit * part.quantity,
            }
        )
    return lines


def listed_part(part: CarPart) -> dict:
    """What everybody on the booking may see."""
    quote = part.listed_quote
    return {
        "id": part.id,
        "repair_option": part.repair_option_id,
        "name": part.name,
        "part_number": part.part_number,
        "quantity": part.quantity,
        "status": part.status,
        "status_label": part.get_status_display(),
        "showroom": quote.showroom,
        "kind_label": quote.get_kind_display(),
        "price": str(quote.price),
        "bill_price": str(price_before_gst(quote)),
        "bill_description": bill_description(part),
        "ready_on": quote.ready_on,
        "expected_on": part.expected_on,
        "arrived_at": part.arrived_at,
    }
