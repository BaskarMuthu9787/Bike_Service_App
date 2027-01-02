"""Advance refunds: workshop sends the money back, customer confirms it arrived."""

from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Q, Sum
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
    """What the workshop may keep: a paid bill, or what a customer owes for cancelling an accepted job."""
    if (
        booking.status == Booking.Status.CANCELLED
        and booking.accepted_at
        and booking.cancelled_by_id == booking.customer_id
    ):
        return booking.total_amount
    if booking.paid_at:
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
    return _open_refund(booking)


def open_refund_for_extra_advance(booking: Booking) -> RefundRequest | None:
    """The bill was smaller than the advance."""
    return _open_refund(booking)


def _open_refund(booking: Booking) -> RefundRequest | None:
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
    refund.escalated_at = None
    refund.updated_by = user
    refund.save(
        update_fields=[
            "status",
            "reference",
            "sent_at",
            "escalated_at",
            "updated_by",
            "updated_at",
        ]
    )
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
    from .earnings import update_earnings

    update_earnings(booking)
    if booking.mechanic_id:
        notify_user(
            booking.mechanic.user,
            title="Refund confirmed",
            body=f"{booking.booking_number}: the customer received ₹{refund.amount}.",
            data=_data(refund, "refund_confirmed"),
        )
    return refund


@transaction.atomic
def report_refund_missing(refund_id: int, user) -> RefundRequest:
    """The workshop says it was sent, the customer says it never arrived."""
    refund = _locked(refund_id)
    booking = refund.booking
    if booking.customer_id != user.id:
        raise PermissionError("Only the customer can report this refund")
    if refund.status != RefundRequest.Status.SENT:
        raise ValueError("The refund has not been marked as sent yet")
    refund.status = RefundRequest.Status.DUE
    refund.escalated_at = timezone.now()
    refund.updated_by = user
    refund.save(update_fields=["status", "escalated_at", "updated_by", "updated_at"])
    notify_user(
        booking.mechanic.user,
        title="Refund not received",
        body=(
            f"{booking.booking_number}: the customer did not receive ₹{refund.amount}. "
            "Check the transfer and mark it as sent again."
        ),
        data=_data(refund, "refund_missing"),
    )
    ref = f" Workshop's reference: {refund.reference}." if refund.reference else ""
    notify_admins(
        title="Refund not received",
        body=f"{booking.booking_number}: the customer did not receive ₹{refund.amount}.{ref}",
        data=_data(refund, "refund_missing", screen="disputes"),
    )
    return refund


def escalate_overdue_refunds() -> int:
    """An unsent refund goes to an admin; an unconfirmed one reminds the customer. Once each."""
    limit = timezone.now() - timedelta(hours=max(int(settings.REFUND_OVERDUE_HOURS), 1))
    overdue = RefundRequest.active.filter(escalated_at__isnull=True).filter(
        Q(status=RefundRequest.Status.DUE, created_at__lte=limit)
        | Q(status=RefundRequest.Status.SENT, sent_at__lte=limit)
    )
    escalated = 0
    for refund_id, status in list(overdue.values_list("pk", "status")):
        with transaction.atomic():
            refund = _locked(refund_id)
            if refund.escalated_at or refund.status != status:
                continue
            refund.escalated_at = timezone.now()
            refund.save(update_fields=["escalated_at", "updated_at"])
            _chase(refund)
            escalated += 1
    return escalated


def _chase(refund: RefundRequest) -> None:
    booking = refund.booking
    if refund.status == RefundRequest.Status.SENT:
        notify_user(
            booking.customer,
            title="Did your refund arrive?",
            body=(
                f"{booking.booking_number}: the workshop says ₹{refund.amount} was sent. "
                "Tell us whether you received it."
            ),
            data=_data(refund, "refund_overdue"),
        )
        return
    if refund.payer == RefundRequest.Payer.WORKSHOP:
        notify_user(
            booking.mechanic.user,
            title="Refund overdue",
            body=(
                f"{booking.booking_number}: ₹{refund.amount} is still owed to the customer. "
                "Send it now and mark it as sent."
            ),
            data=_data(refund, "refund_overdue"),
        )
        who = "the workshop has not refunded"
    else:
        who = "we have not refunded"
    notify_admins(
        title="Refund overdue",
        body=f"{booking.booking_number}: {who} ₹{refund.amount} to the customer.",
        data=_data(refund, "refund_overdue", screen="disputes"),
    )


def refund_by_admin(refund_id: int, admin, reference: str = "") -> RefundRequest:
    """Fallback when the workshop does not pay, and the normal route for Razorpay money.

    Each payment commits on its own: money already returned must stay recorded
    even if a later payment fails.
    """
    from .services import PaymentService

    refund = RefundRequest.active.get(pk=refund_id)
    if refund.status not in OPEN_STATUSES:
        raise ValueError("This refund is already closed")
    reference = reference.strip()[:64]
    left = refund.amount
    parts = []
    for payment in _refundable_payments(refund):
        part = min(left, payment.amount - payment.refund_amount)
        if part > 0:
            parts.append((payment, part))
            left -= part
    if any(payment.method != Payment.Method.RAZORPAY for payment, _ in parts) and len(reference) < 3:
        raise ValueError("Enter the UPI reference of the money you sent to the customer")
    if left > 0:
        raise ValueError("The received payments do not cover this refund")
    for payment, part in parts:
        PaymentService.refund(payment, part, admin, reference=reference, request_id=refund.pk)
    refund.refresh_from_db()
    return refund


def _refundable_payments(refund: RefundRequest):
    return refund.booking.payments.filter(
        status__in=(Payment.Status.CAPTURED, Payment.Status.PARTIALLY_REFUNDED)
    ).order_by("created_at")


def lock_open_refund(booking_id: int) -> RefundRequest | None:
    return (
        RefundRequest.active.select_for_update(of=("self",))
        .select_related("booking", "booking__customer", "booking__mechanic__user")
        .filter(booking_id=booking_id, status__in=OPEN_STATUSES)
        .first()
    )


def _record_on_payments(refund: RefundRequest) -> None:
    """Spread the refund over the captured payments so reports stop counting it as revenue."""
    left = refund.amount
    for payment in _refundable_payments(refund):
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


def settle_with_admin_refund(
    refund: RefundRequest | None, amount: Decimal, admin, reference: str = ""
) -> None:
    """An admin returned the money: close (or reduce) the open refund request."""
    if not refund:
        return
    if amount < refund.amount:
        refund.amount -= amount
        refund.save(update_fields=["amount", "updated_at"])
        return
    refund.status = RefundRequest.Status.ADMIN_REFUNDED
    refund.confirmed_at = timezone.now()
    refund.reference = reference or refund.reference
    refund.updated_by = admin
    refund.save(
        update_fields=["status", "confirmed_at", "reference", "updated_by", "updated_at"]
    )
    number = refund.booking.booking_number
    notify_user(
        refund.booking.customer,
        title="Refund issued",
        body=f"{number}: ₹{refund.amount} was refunded by our team.",
        data=_data(refund, "refund_issued"),
    )
    if refund.payer == RefundRequest.Payer.WORKSHOP:
        notify_user(
            refund.booking.mechanic.user,
            title="Refund handled by admin",
            body=f"{number}: our team refunded ₹{refund.amount}. Do not send it to the customer again.",
            data=_data(refund, "refund_issued"),
        )
