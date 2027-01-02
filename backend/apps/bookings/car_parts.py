"""Parts a garage buys from showrooms by phone, for car jobs only.

The garage writes down each showroom's answer, picks one, and puts the part on the repair
list. After the customer agrees it orders the part, and the job waits until it arrives.

Three people can bring the part: the garage (owner or colleague, a trip the customer pays
for), the car owner (who then pays the showroom directly), or the showroom itself.
"""

from datetime import date
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.notifications.services import notify_user

from .access import can_submit_estimate
from .logistics import fee_from_km, mechanic_workshop_coords, road_distance_km
from .models import Booking, BookingLegAssignment, BookingRepairOption, CarPart, CarPartQuote

OPEN_STATUSES = (Booking.Status.IN_SERVICE, Booking.Status.AWAITING_REPAIR_APPROVAL)
APPROVED = BookingRepairOption.Decision.APPROVED
ON_THE_WAY = (CarPart.Status.ORDERED, CarPart.Status.COLLECTED)
OPEN_RUN = (BookingLegAssignment.Status.PENDING, BookingLegAssignment.Status.ACTIVE)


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


def _is_cancelled(booking: Booking) -> bool:
    return booking.cancellation_return_pending or booking.status == Booking.Status.CANCELLED


def _open_part(
    booking: Booking, user, part_id: int, *, garage_only: bool = True, after_cancel: bool = False
) -> CarPart:
    if garage_only:
        check_garage(booking, user)
    part = (
        CarPart.active.select_for_update(of=("self",))
        .select_related("repair_option", "chosen_quote", "listed_quote__place", "run")
        .filter(pk=part_id, booking=booking)
        .first()
    )
    if not part:
        raise ValueError("Part not found")
    if after_cancel and _is_cancelled(booking) and part.status in ON_THE_WAY:
        return part  # the customer cancelled, but pays for this part and still gets it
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
    part.asks.filter(status="waiting").update(status="closed")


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


@transaction.atomic
def set_collect_by(booking: Booking, user, part_id: int, collect_by: str) -> CarPart:
    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ASKING:
        raise ValueError("This part is already ordered")
    if collect_by not in CarPart.Collect.values:
        raise ValueError("Choose who brings the part")
    part.collect_by = collect_by
    part.save(update_fields=["collect_by", "updated_at"])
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
    if part.collect_by != part.listed_collect_by:
        raise ValueError("You changed who brings the part after the customer approved. Send the repair list again.")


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
    from .car_showroom_portal import tell_showroom_ordered

    tell_showroom_ordered(part)
    when = f" It should come by {_show_date(part.expected_on)}." if part.expected_on else ""
    if part.collect_by == CarPart.Collect.CUSTOMER:
        quote = part.listed_quote
        where = f", {quote.place.address}" if quote.place and quote.place.address else ""
        call = f" Call {quote.phone} first." if quote.phone else ""
        _tell_customer(
            booking, "part_ordered", "Collect your part",
            f"{part.name} is ordered.{when} Collect it from {quote.showroom}{where} and pay "
            f"₹{quote.price * part.quantity} there.{call}",
        )
    else:
        _tell_customer(booking, "part_ordered", "Part ordered", f"{part.name} is ordered from the showroom.{when}")
    return part


@transaction.atomic
def change_date(booking: Booking, user, part_id: int, expected_on: date) -> CarPart:
    part = _open_part(booking, user, part_id)
    if part.status not in ON_THE_WAY:
        raise ValueError("This part is not on the way")
    if expected_on < timezone.localdate():
        raise ValueError("Choose today or a later date")
    save_date(part, expected_on)
    return part


def save_date(part: CarPart, expected_on: date) -> None:
    if expected_on == part.expected_on:
        return
    part.expected_on = expected_on
    part.save(update_fields=["expected_on", "updated_at"])
    _tell_customer(
        part.booking, "part_date_changed", "New date for your part",
        f"{part.name} is now expected on {_show_date(expected_on)}.",
    )


@transaction.atomic
def part_arrived(booking: Booking, user, part_id: int, bill_number: str = "") -> CarPart:
    """Also for a part bought over the counter without ordering it first."""
    part = _open_part(booking, user, part_id, garage_only=False, after_cancel=True)
    if not (can_submit_estimate(user, booking) or _is_runner(part, user)):
        raise PermissionError("Only the garage can say that the part is here")
    if part.status not in (CarPart.Status.ASKING, *ON_THE_WAY):
        raise ValueError("This part has already arrived")
    cancelled = _is_cancelled(booking)
    if not cancelled:
        _check_agreed(part)
    part.status = CarPart.Status.ARRIVED
    part.arrived_at = timezone.now()
    part.bill_number = bill_number or part.bill_number  # the showroom may have entered it
    part.save(update_fields=["status", "arrived_at", "bill_number", "updated_at"])
    if part.run_id:
        _finish_run(part.run)
    then = "You paid for it, so ask the garage for it." if cancelled else "The repair goes on."
    _tell_customer(booking, "part_arrived", "Part arrived", f"{part.name} reached the garage. {then}")
    return part


def _is_runner(part: CarPart, user) -> bool:
    run = part.run
    return bool(run and run.assigned_user_id == user.id and run.status == BookingLegAssignment.Status.ACTIVE)


@transaction.atomic
def part_collected(booking: Booking, user, part_id: int) -> CarPart:
    """Whoever went to the showroom has the part in hand."""
    part = _open_part(booking, user, part_id, garage_only=False)
    by_owner = part.collect_by == CarPart.Collect.CUSTOMER and booking.customer_id == user.id
    by_garage = part.collect_by == CarPart.Collect.GARAGE and (
        can_submit_estimate(user, booking) or _is_runner(part, user)
    )
    if not (by_owner or by_garage):
        raise PermissionError("You are not the one who collects this part")
    if part.status != CarPart.Status.ORDERED:
        raise ValueError("This part is not waiting at the showroom")
    part.status = CarPart.Status.COLLECTED
    part.save(update_fields=["status", "updated_at"])
    if by_owner:
        notify_user(
            booking.mechanic.user,
            title="Car owner has the part",
            body=f"{booking.booking_number}: {part.name} is collected and is coming to your garage.",
            data={"booking_id": booking.id, "event": "part_collected", "screen": "booking"},
        )
    else:
        _tell_customer(booking, "part_collected", "Part collected", f"{part.name} is on its way to the garage.")
    return part


def _same_showroom(part: CarPart, other: CarPart) -> bool:
    a, b = part.listed_quote, other.listed_quote
    if a.place_id or b.place_id:
        return a.place_id == b.place_id
    return a.showroom.strip().lower() == b.showroom.strip().lower()


@transaction.atomic
def send_colleague(booking: Booking, user, part_id: int, member_id: int) -> BookingLegAssignment:
    """One trip brings every ordered part that waits at the same showroom."""
    from apps.mechanics.models import MechanicWorkshopMember

    from .leg_assignments import expected_payout

    part = _open_part(booking, user, part_id)
    if part.status != CarPart.Status.ORDERED or part.collect_by != CarPart.Collect.GARAGE:
        raise ValueError("Send a colleague only for an ordered part that the garage collects")
    member = MechanicWorkshopMember.active.filter(
        pk=member_id, owner_profile=booking.mechanic, is_active=True
    ).first()
    if not member:
        raise ValueError("Colleague not found in your team")
    if not member.available_for_runs:
        raise ValueError("This colleague is not available today")
    if part.run_id and part.run.status in OPEN_RUN:
        cancel_run(part.run, "The owner changed who collects the part.")
    run = BookingLegAssignment.objects.create(
        booking=booking,
        leg=BookingLegAssignment.Leg.PARTS_COLLECT,
        assigned_user=member.member_user,
        assigned_by=user,
        status=BookingLegAssignment.Status.PENDING,
    )
    waiting = booking.car_parts.filter(
        is_deleted=False, status=CarPart.Status.ORDERED, listed_collect_by=CarPart.Collect.GARAGE
    ).select_related("listed_quote")
    ids = [p.id for p in waiting if _same_showroom(part, p)]
    CarPart.objects.filter(pk__in=ids).update(run=run)
    notify_user(
        member.member_user,
        title="New run: collect parts",
        body=(
            f"Collect {len(ids)} part(s) from {part.listed_quote.showroom} for {booking.booking_number}. "
            f"You earn at least ₹{expected_payout(run)}. Accept to start."
        ),
        data={"booking_id": booking.id, "leg": run.leg, "assignment_id": run.id},
    )
    return run


def cancel_run(run: BookingLegAssignment, why: str) -> None:
    run.status = BookingLegAssignment.Status.CANCELLED
    run.save(update_fields=["status", "updated_at"])
    notify_user(
        run.assigned_user,
        title="Run cancelled",
        body=f"{run.booking.booking_number}: you do not need to collect the parts. {why}",
        data={"booking_id": run.booking_id, "leg": run.leg, "screen": "runs"},
    )


def _finish_run(run: BookingLegAssignment) -> None:
    """The run is over when its last part is at the garage."""
    from .leg_assignments import complete_leg

    if run.status not in OPEN_RUN or run.car_parts.filter(is_deleted=False, status__in=ON_THE_WAY).exists():
        return
    if run.status == BookingLegAssignment.Status.PENDING:
        cancel_run(run, "The parts are already at the garage.")
    else:
        complete_leg(run)


def remind_due_parts() -> int:
    """On the promised day, ask the garage whether the part has come. Once for each date."""
    due = CarPart.active.filter(
        status__in=ON_THE_WAY, expected_on__lte=timezone.localdate(), booking__is_deleted=False
    ).exclude(reminded_for=F("expected_on")).select_related("booking__mechanic__user")
    sent = 0
    for part in due:
        CarPart.objects.filter(pk=part.pk).update(reminded_for=part.expected_on)
        if not part.booking.mechanic_id:
            continue
        notify_user(
            part.booking.mechanic.user,
            title="Is the part here?",
            body=(
                f"{part.booking.booking_number}: {part.name} was promised for {_show_date(part.expected_on)}. "
                "Mark it as arrived, or give the customer a new date."
            ),
            data={"booking_id": part.booking_id, "event": "part_due", "screen": "booking"},
        )
        sent += 1
    return sent


# ------------------------------------------------------------ used by the repair list and the job


def take_parts_off_list(booking: Booking) -> None:
    booking.car_parts.filter(is_deleted=False).update(
        repair_option=None, listed_quote=None, listed_collect_by="", collect_fee=0, collect_km=0
    )


def _on_bill(part: CarPart) -> Decimal:
    """What this part adds to the garage's bill, before GST."""
    price = Decimal("0")
    if part.listed_collect_by != CarPart.Collect.CUSTOMER:
        price = price_before_gst(part.listed_quote) * part.quantity
    return price + part.collect_fee


def _trip_price(booking: Booking, part: CarPart) -> tuple[Decimal, Decimal]:
    """(km, fee) from the garage to the showroom. Parts from one showroom share one trip."""
    nothing = Decimal("0"), Decimal("0")
    place = part.listed_quote.place
    start = mechanic_workshop_coords(booking.mechanic)
    if part.listed_collect_by != CarPart.Collect.GARAGE or not place or not start:
        return nothing
    if booking.car_parts.filter(
        is_deleted=False, repair_option__isnull=False, listed_quote__place=place, collect_fee__gt=0
    ).exclude(pk=part.pk).exists():
        return nothing
    km, _source = road_distance_km(
        *start, float(place.latitude), float(place.longitude), context=f"booking-{booking.pk}-part"
    )
    km = round(km, 2)
    return Decimal(str(km)), fee_from_km(km, booking.vertical)


def customer_collects(booking: Booking, part_ids: list[int]) -> None:
    """While answering the list, the car owner decides to fetch parts and pay the showroom.

    It counts for every part from that showroom, so no trip is left half paid.
    """
    listed = list(
        booking.car_parts.filter(
            is_deleted=False, repair_option__is_deleted=False, status=CarPart.Status.ASKING
        ).select_related("listed_quote", "repair_option")
    )
    wanted = [p for p in listed if p.id in part_ids]
    if len(wanted) != len(set(part_ids)):
        raise ValueError("A part was not found in this list")
    for part in listed:
        if part.listed_collect_by == CarPart.Collect.CUSTOMER or not any(_same_showroom(part, w) for w in wanted):
            continue
        before = _on_bill(part)
        part.collect_by = part.listed_collect_by = CarPart.Collect.CUSTOMER
        part.collect_km = part.collect_fee = Decimal("0")
        part.save(update_fields=["collect_by", "listed_collect_by", "collect_km", "collect_fee", "updated_at"])
        BookingRepairOption.objects.filter(pk=part.repair_option_id).update(
            parts_amount=F("parts_amount") - before
        )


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
        part.listed_collect_by = part.collect_by
        part.collect_km, part.collect_fee = _trip_price(booking, part)
        part.save(
            update_fields=[
                "repair_option", "listed_quote", "listed_collect_by", "collect_km", "collect_fee", "updated_at",
            ]
        )
        option.parts_amount += _on_bill(part)
    if part_ids:
        option.save(update_fields=["parts_amount", "updated_at"])


def assert_ordered_parts_listed(booking: Booking) -> None:
    left_out = booking.car_parts.filter(
        is_deleted=False,
        repair_option=None,
        status__in=(*ON_THE_WAY, CarPart.Status.ARRIVED),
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


def cancel_ordered_parts(booking: Booking, *, customer_pays: bool = False) -> None:
    """The booking is off: the garage has to tell the showroom, except for parts the customer pays for."""
    if booking.vertical != Booking.Vertical.CAR:
        return
    from .car_cancel import bought_parts
    from .car_showroom_portal import tell_showroom_cancelled

    kept = list(bought_parts(booking).filter(status__in=ON_THE_WAY)) if customer_pays else []
    dropped = booking.car_parts.filter(is_deleted=False).exclude(pk__in=[p.pk for p in kept])
    for part in dropped.select_related("listed_quote__place"):
        tell_showroom_cancelled(part)
    names = list(dropped.filter(status__in=ON_THE_WAY).values_list("name", flat=True))
    dropped.filter(status__in=(CarPart.Status.ASKING, *ON_THE_WAY)).update(status=CarPart.Status.CANCELLED)
    if kept and booking.mechanic_id:
        notify_user(
            booking.mechanic.user,
            title="Give the ordered parts to the customer",
            body=(
                f"{booking.booking_number} was cancelled, and the customer pays for: "
                f"{', '.join(p.name for p in kept)}. Collect them from the showroom and hand them over."
            ),
            data={"booking_id": booking.id, "event": "parts_to_hand_over", "screen": "booking"},
        )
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


def trip_description(part: CarPart) -> str:
    return f"Collecting parts from {part.listed_quote.showroom} ({part.collect_km} km)"


def part_lines(part: CarPart, *, trip: bool = True) -> list[dict]:
    """The bill lines for one showroom part, before GST."""
    lines = []
    if part.listed_collect_by != CarPart.Collect.CUSTOMER:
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
    if trip and part.collect_fee > 0:
        lines.append(
            {
                "item_type": "other",
                "description": trip_description(part),
                "quantity": 1,
                "unit_price": part.collect_fee,
                "total_price": part.collect_fee,
            }
        )
    return lines


def bill_lines(option: BookingRepairOption) -> list[dict]:
    """The bill lines for every showroom part of an approved job."""
    parts = option.car_parts.filter(is_deleted=False, listed_quote__isnull=False).select_related("listed_quote")
    return [line for part in parts for line in part_lines(part)]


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
        "collect_by": part.listed_collect_by,
        "collect_km": str(part.collect_km),
        "collect_fee": str(part.collect_fee),
        "trip_description": trip_description(part),
        "phone": quote.phone,
        "place": (
            {
                "address": quote.place.address,
                "lat": float(quote.place.latitude),
                "lng": float(quote.place.longitude),
            }
            if quote.place
            else None
        ),
        "run": part.run_id,
        "ready": part.ready_at is not None,
        "has_photo": bool(part.photo),
        "has_bill_photo": bool(part.bill_photo),
        "expected_on": part.expected_on,
        "arrived_at": part.arrived_at,
    }
