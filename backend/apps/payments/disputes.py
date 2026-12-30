"""UPI payments the workshop did not confirm in time go to an admin."""

from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.notifications.services import notify_admins, notify_user

from .models import Payment, PaymentDispute


def confirm_timeout() -> timedelta:
    return timedelta(minutes=max(int(settings.PAYMENT_CONFIRM_TIMEOUT_MINUTES), 1))


def _data(payment: Payment, event: str, screen: str) -> dict:
    return {
        "booking_id": payment.booking_id,
        "booking_number": payment.booking.booking_number,
        "payment_id": payment.id,
        "event": event,
        "screen": screen,
    }


def open_overdue_disputes() -> int:
    now = timezone.now()
    overdue = (
        Payment.active.filter(
            status=Payment.Status.PENDING,
            method__startswith="upi_",
            customer_reported_at__isnull=False,
            dispute__isnull=True,
        )
        # Payments reported before this feature have no deadline stored.
        .filter(
            Q(confirm_due_at__lte=now)
            | Q(confirm_due_at__isnull=True, customer_reported_at__lte=now - confirm_timeout())
        )
        .select_related("booking")
    )
    opened = 0
    for payment in overdue:
        with transaction.atomic():
            locked = Payment.objects.select_for_update().get(pk=payment.pk)
            if locked.status != Payment.Status.PENDING:
                # Confirmed while the timer was running.
                continue
            _, created = PaymentDispute.objects.get_or_create(payment=payment)
            if not created:
                continue
            notify_admins(
                title="Payment dispute opened",
                body=(
                    f"{payment.booking.booking_number}: the customer reported ₹{payment.amount} "
                    "and the workshop did not confirm it in time."
                ),
                data=_data(payment, "dispute_opened", "disputes"),
            )
            opened += 1
    return opened


@transaction.atomic
def decide_dispute(dispute_id: int, admin, *, confirm: bool, note: str = "") -> PaymentDispute:
    from .services import PaymentService

    # Lock the payment first, like the workshop's own confirmation does, to avoid a deadlock.
    payment = PaymentService.lock_payment(PaymentDispute.active.get(pk=dispute_id).payment_id)
    dispute = PaymentDispute.active.select_for_update().get(pk=dispute_id)
    if dispute.status != PaymentDispute.Status.OPEN:
        raise ValueError("This dispute is already decided")
    note = (note or "").strip()
    if not confirm and len(note) < 3:
        raise ValueError("Enter a reason for rejecting the payment")
    if confirm:
        payment = PaymentService.capture_reported_upi(payment.pk, admin)
    else:
        if payment.status != Payment.Status.PENDING:
            raise ValueError("Payment is not pending")
        payment.status = Payment.Status.FAILED
        payment.updated_by = admin
        payment.save(update_fields=["status", "updated_by", "updated_at"])
    close_dispute(payment, admin, confirmed=confirm, note=note)
    booking = payment.booking
    outcome = (
        f"admin confirmed the payment of ₹{payment.amount}."
        if confirm
        else f"admin could not verify the payment of ₹{payment.amount}. {note}"
    )
    event = "dispute_confirmed" if confirm else "dispute_rejected"
    title = "Payment confirmed by admin" if confirm else "Payment not verified"
    notify_user(
        booking.customer,
        title=title,
        body=f"{booking.booking_number}: {outcome}"
        + ("" if confirm else " You can pay again or contact support."),
        data=_data(payment, event, "billing"),
    )
    if booking.mechanic_id:
        notify_user(
            booking.mechanic.user,
            title=title,
            body=f"{booking.booking_number}: {outcome}",
            data=_data(payment, event, "billing"),
        )
    dispute.refresh_from_db()
    return dispute


def close_dispute(payment: Payment, user, *, confirmed: bool, note: str = "") -> None:
    PaymentDispute.objects.filter(payment=payment, status=PaymentDispute.Status.OPEN).update(
        status=PaymentDispute.Status.CONFIRMED if confirmed else PaymentDispute.Status.REJECTED,
        resolved_at=timezone.now(),
        resolved_by=user,
        resolution_note=note,
        updated_at=timezone.now(),
    )
