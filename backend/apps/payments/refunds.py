"""Advance refunds: workshop sends the money back, customer confirms it arrived."""

from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.bookings.models import Booking
from apps.notifications.services import notify_admins, notify_user

from .models import Payment, RefundRequest

OPEN_STATUSES = (RefundRequest.Status.DUE, RefundRequest.Status.SENT)


def _data(refund: RefundRequest, event: str, screen: str = "booking") -> dict:
    return {
        "booking_id": refund.booking_id,
        "booking_number": refund.booking.booking_number,
        "refund_id": refund.id,
        "event": event,
        "screen": screen,
    }


def _amount_kept(booking: Booking) -> Decimal:
    """What the workshop may keep. Only a customer who cancels an accepted job owes anything."""
    if (
        booking.status == Booking.Status.CANCELLED
        and booking.accepted_at
        and booking.cancelled_by_id == booking.customer_id
    ):
        return booking.total_amount
    return Decimal("0")


def _refundable(booking: Booking) -> Decimal:
    returned = booking.payments.aggregate(s=Sum("refund_amount"))["s"] or Decimal("0")
    promised = booking.refund_requests.filter(
        is_deleted=False, status__in=OPEN_STATUSES
    ).aggregate(s=Sum("amount"))["s"] or Decimal("0")
    return booking.advance_paid - _amount_kept(booking) - returned - promised


@transaction.atomic
def open_refund_for_dead_booking(booking: Booking) -> RefundRequest | None:
    """Safe to call more than once: only money not yet refunded or promised is added."""
    if booking.advance_paid <= 0:
        return None
    amount = _refundable(booking)
    if amount <= 0:
        return None
    paid_by_upi = booking.payments.filter(
        status=Payment.Status.CAPTURED, method__startswith="upi_"
    ).exists()
    # Razorpay money sits with the platform, so the workshop cannot return it.
    payer = (
        RefundRequest.Payer.WORKSHOP
        if paid_by_upi and booking.mechanic_id
        else RefundRequest.Payer.PLATFORM
    )
    refund = RefundRequest.objects.create(booking=booking, amount=amount, payer=payer)
    notify_user(
        booking.customer,
        title="Refund due",
        body=(
            f"{booking.booking_number}: ₹{amount} of your advance will be refunded. "
            "Confirm here when you receive it."
        ),
        data=_data(refund, "refund_due"),
    )
    if payer == RefundRequest.Payer.WORKSHOP:
        notify_user(
            booking.mechanic.user,
            title="Refund the customer",
            body=(
                f"{booking.booking_number}: send ₹{amount} back to the customer, "
                "then mark the refund as sent."
            ),
            data=_data(refund, "refund_due"),
        )
    else:
        notify_admins(
            title="Refund due from platform",
            body=f"{booking.booking_number}: refund ₹{amount} to the customer.",
            data=_data(refund, "refund_due", screen="disputes"),
        )
    return refund


def _locked(refund_id: int) -> RefundRequest:
    return (
        RefundRequest.active.select_for_update(of=("self",))
        .select_related("booking", "booking__customer", "booking__mechanic__user")
        .get(pk=refund_id)
    )


@transaction.atomic
def mark_refund_sent(refund_id: int, user, reference: str = "") -> RefundRequest:
    refund = _locked(refund_id)
    booking = refund.booking
    if refund.payer != RefundRequest.Payer.WORKSHOP:
        raise PermissionError("This refund is paid by the platform")
    if not booking.mechanic_id or booking.mechanic.user_id != user.id:
        raise PermissionError("Only the assigned workshop can send this refund")
    if refund.status != RefundRequest.Status.DUE:
        raise ValueError("This refund is not waiting to be sent")
    refund.status = RefundRequest.Status.SENT
    refund.reference = reference.strip()[:64]
    refund.sent_at = timezone.now()
    refund.updated_by = user
    refund.save(update_fields=["status", "reference", "sent_at", "updated_by", "updated_at"])
    ref = f" (reference {refund.reference})" if refund.reference else ""
    notify_user(
        booking.customer,
        title="Confirm your refund",
        body=(
            f"{booking.booking_number}: the workshop says ₹{refund.amount} was sent{ref}. "
            "Confirm once it is in your account."
        ),
        data=_data(refund, "refund_sent"),
    )
    return refund


@transaction.atomic
def confirm_refund_received(refund_id: int, user) -> RefundRequest:
    refund = _locked(refund_id)
    booking = refund.booking
    if booking.customer_id != user.id:
        raise PermissionError("Only the customer can confirm this refund")
    if refund.status != RefundRequest.Status.SENT:
        raise ValueError("The refund has not been marked as sent yet")
    refund.status = RefundRequest.Status.CONFIRMED
    refund.confirmed_at = timezone.now()
    refund.updated_by = user
    refund.save(update_fields=["status", "confirmed_at", "updated_by", "updated_at"])
    _record_on_payments(refund)
    if booking.mechanic_id:
        notify_user(
            booking.mechanic.user,
            title="Refund confirmed",
            body=f"{booking.booking_number}: the customer received ₹{refund.amount}.",
            data=_data(refund, "refund_confirmed"),
        )
    return refund


def _record_on_payments(refund: RefundRequest) -> None:
    """Spread the refund over the captured payments so reports stop counting it as revenue."""
    left = refund.amount
    for payment in refund.booking.payments.filter(
        status__in=(Payment.Status.CAPTURED, Payment.Status.PARTIALLY_REFUNDED)
    ).order_by("created_at"):
        part = min(left, payment.amount - payment.refund_amount)
        if part <= 0:
            continue
        payment.refund_amount += part
        payment.status = (
            Payment.Status.REFUNDED
            if payment.refund_amount >= payment.amount
            else Payment.Status.PARTIALLY_REFUNDED
        )
        payment.save(update_fields=["refund_amount", "status", "updated_at"])
        left -= part


def settle_with_admin_refund(payment: Payment, amount: Decimal, admin) -> None:
    """Admin used the Razorpay fallback: close (or reduce) the open refund request."""
    refund = (
        RefundRequest.active.select_related("booking", "booking__customer")
        .filter(booking_id=payment.booking_id, status__in=OPEN_STATUSES)
        .first()
    )
    if not refund:
        return
    if amount < refund.amount:
        refund.amount -= amount
        refund.save(update_fields=["amount", "updated_at"])
        return
    refund.status = RefundRequest.Status.ADMIN_REFUNDED
    refund.confirmed_at = timezone.now()
    refund.updated_by = admin
    refund.save(update_fields=["status", "confirmed_at", "updated_by", "updated_at"])
    notify_user(
        refund.booking.customer,
        title="Refund issued",
        body=f"{refund.booking.booking_number}: ₹{refund.amount} was refunded by our team.",
        data=_data(refund, "refund_issued"),
    )
