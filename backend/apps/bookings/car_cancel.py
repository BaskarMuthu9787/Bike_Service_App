"""What a customer pays for cancelling a car job.

It is free until the customer approves the repairs. After that they pay for the parts the
garage ordered, for work that is finished, and for the pickup and return trips. If they
chose "Do later" for everything, the inspection bill they got still counts.
"""

from decimal import Decimal

from django.db import transaction

from .models import Booking, BookingRepairOption, CarPart, EstimateLineItem

BOUGHT = (CarPart.Status.ORDERED, CarPart.Status.COLLECTED, CarPart.Status.ARRIVED)
WORK_DONE = (Booking.Status.REPAIR_FINISHED, Booking.Status.WAITING_APPROVAL)


def _approved(booking: Booking):
    return booking.repair_options.filter(
        is_deleted=False, customer_decision=BookingRepairOption.Decision.APPROVED
    )


def bought_parts(booking: Booking):
    """Parts the garage pays for. A part the car owner collects is paid at the showroom instead."""
    return (
        booking.car_parts.filter(is_deleted=False, status__in=BOUGHT, listed_quote__isnull=False)
        .exclude(listed_collect_by=CarPart.Collect.CUSTOMER)
        .select_related("listed_quote")
    )


def cancel_is_charged(booking: Booking) -> bool:
    """Gives the same answer before and after the cancellation: approvals and bought parts are kept."""
    return booking.vertical == Booking.Vertical.CAR and (
        booking.inspection_only or _approved(booking).exists() or bought_parts(booking).exists()
    )


def cancel_lines(booking: Booking) -> list[dict]:
    """The bill lines before GST. Trips are not here: they are on the booking itself."""
    from .car_parts import part_lines
    from .services import approved_work_lines

    if not cancel_is_charged(booking):
        return []
    if booking.status == Booking.Status.WAITING_APPROVAL and not booking.bill_change_pending:
        fields = ("item_type", "description", "quantity", "unit_price", "total_price")
        return list(booking.estimate_items.filter(is_deleted=False).values(*fields))
    if booking.status in WORK_DONE:
        # Not billed yet, or a higher bill the customer never accepted: only what they approved.
        return [line for option in _approved(booking) for line in approved_work_lines(option)]
    return [
        line
        for part in bought_parts(booking)
        for line in part_lines(part, trip=part.status != CarPart.Status.ORDERED)
    ]


def lines_total(lines: list[dict]) -> Decimal:
    return sum((line["total_price"] for line in lines), Decimal("0"))


@transaction.atomic
def write_cancel_bill(booking: Booking, user) -> None:
    lines = cancel_lines(booking)
    booking.estimate_items.filter(is_deleted=False).update(is_deleted=True)
    for line in lines:
        EstimateLineItem.objects.create(booking=booking, created_by=user, **line)
