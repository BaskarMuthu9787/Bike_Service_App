"""What a workshop has earned: money it received and kept, once the job is settled."""

from decimal import Decimal

from django.db import transaction
from django.db.models import F, Sum

from apps.bookings.models import Booking
from apps.mechanics.models import MechanicProfile

from .models import Payment
from .refunds import _amount_kept


def earned_on(booking: Booking) -> Decimal:
    """Nothing until the job is paid. A cancelled job earns only what may be kept."""
    totals = booking.payments.filter(
        is_deleted=False,
        status__in=(
            Payment.Status.CAPTURED,
            Payment.Status.PARTIALLY_REFUNDED,
            Payment.Status.REFUNDED,
        ),
    ).aggregate(received=Sum("amount"), returned=Sum("refund_amount"))
    held = (totals["received"] or Decimal("0")) - (totals["returned"] or Decimal("0"))
    if booking.paid_at:
        return min(held, booking.total_amount)  # an advance above the bill goes back
    return min(held, _amount_kept(booking))


@transaction.atomic
def update_earnings(booking: Booking) -> None:
    """Safe to call again: only the difference since last time reaches the workshop's total."""
    current = Booking.objects.select_for_update().get(pk=booking.pk)
    if not current.mechanic_id:
        return
    earned = earned_on(current)
    change = earned - current.workshop_earned
    if change:
        Booking.objects.filter(pk=current.pk).update(workshop_earned=earned)
        MechanicProfile.objects.filter(pk=current.mechanic_id).update(
            total_earnings=F("total_earnings") + change
        )
    # The caller may still save its own copy of the booking.
    booking.workshop_earned = earned
