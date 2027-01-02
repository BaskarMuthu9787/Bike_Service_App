import hashlib
import hmac
import logging
from decimal import Decimal
from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction

from apps.bookings.models import Booking
from apps.bookings.services import (
    DEAD_STATUSES,
    BookingService,
    assert_advance_payable,
    assert_final_payment_ready,
    owes_cancellation_charge,
    requires_doorstep_return,
)

from django.utils import timezone

from .models import Payment
from .disputes import close_dispute, confirm_timeout
from .earnings import update_earnings
from .pdf_reports import build_invoice_pdf
from .refunds import (
    lock_open_refund,
    open_refund_for_dead_booking,
    open_refund_for_extra_advance,
    settle_with_admin_refund,
)
from .upi import build_upi_pay_uri

logger = logging.getLogger(__name__)


def get_razorpay_client():
    if not settings.RAZORPAY_KEY_ID or not settings.RAZORPAY_KEY_SECRET:
        return None
    import razorpay

    return razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))


def assert_payable(booking: Booking, purpose: str) -> None:
    if purpose == Payment.Purpose.ADVANCE:
        assert_booking_payable(booking)
        assert_advance_payable(booking)
    elif not owes_cancellation_charge(booking):
        assert_booking_payable(booking)
        assert_final_payment_ready(booking)


def assert_booking_payable(booking: Booking) -> None:
    if booking.status in DEAD_STATUSES or booking.cancellation_return_pending:
        raise ValueError("This booking is cancelled or closed and cannot be paid")


class PaymentService:
    UPI_METHODS = {
        "gpay": Payment.Method.UPI_GPAY,
        "phonepe": Payment.Method.UPI_PHONEPE,
        "paytm": Payment.Method.UPI_PAYTM,
    }

    @staticmethod
    def compute_amount(booking: Booking, purpose: str) -> Decimal:
        if purpose == Payment.Purpose.ADVANCE and booking.vertical == Booking.Vertical.CAR:
            amount = Decimal(str(settings.CAR_ADVANCE_AMOUNT))
        elif purpose == Payment.Purpose.ADVANCE:
            amount = Decimal(str(booking.total_amount or 200)) * Decimal("0.3")
            if amount < 50:
                amount = Decimal("50")
        else:
            amount = booking.amount_due
        return amount.quantize(Decimal("0.01"))

    @staticmethod
    def amount_to_pay(booking: Booking, purpose: str) -> Decimal:
        amount = PaymentService.compute_amount(booking, purpose)
        if amount <= 0:
            raise ValueError("There is nothing to pay on this booking")
        return amount

    @staticmethod
    def _close_paid_bill(booking: Booking, user, received: Decimal) -> None:
        """Nothing is left to pay: move the job on and tell the workshop."""
        if booking.status == Booking.Status.WAITING_APPROVAL:
            BookingService.transition(
                booking,
                Booking.Status.COMPLETED,
                user,
                "Customer paid final bill",
            )
            booking.refresh_from_db()
        BookingService.transition(booking, Booking.Status.PAID, user, "Payment captured")
        if booking.service_mode == Booking.ServiceMode.WORKSHOP_VISIT:
            try:
                BookingService.transition(
                    booking, Booking.Status.CLOSED, user, "Auto-closed after payment"
                )
            except ValueError:
                pass
        from apps.notifications.services import notify_user

        if booking.mechanic:
            if booking.service_mode == Booking.ServiceMode.PICKUP:
                if booking.drop_mode == Booking.DropMode.WORKSHOP_PICKUP:
                    body = (
                        f"{booking.booking_number}: payment received. "
                        "Customer will collect from your workshop — mark closed when handed over."
                    )
                elif requires_doorstep_return(booking):
                    body = (
                        f"{booking.booking_number}: payment received. "
                        "Start return delivery when the vehicle is ready to leave the workshop."
                    )
                else:
                    body = f"{booking.booking_number}: final payment received."
                notify_user(
                    booking.mechanic.user,
                    title="Final payment received",
                    body=body,
                    data={
                        "booking_id": booking.id,
                        "drop_mode": booking.drop_mode or "",
                        "event": "final_payment_received",
                        "screen": "booking",
                    },
                )
            if booking.inspection_only:
                next_step = (
                    "Start the return delivery."
                    if requires_doorstep_return(booking)
                    else "Hand the vehicle back to the customer."
                )
                notify_user(
                    booking.mechanic.user,
                    title="Inspection bill paid",
                    body=f"{booking.booking_number}: ₹{received} received. {next_step}",
                    data={
                        "booking_id": booking.id,
                        "event": "inspection_bill_paid",
                        "screen": "booking",
                    },
                )
        if booking.mechanic:
            booking.mechanic.jobs_completed += 1
            booking.mechanic.save(update_fields=["jobs_completed", "updated_at"])

    @staticmethod
    @transaction.atomic
    def settle_with_advance(booking: Booking, user) -> Booking:
        """The advance covers the whole bill: accept it, and send back what is left over."""
        booking = Booking.objects.select_for_update().get(pk=booking.pk)
        if booking.customer_id != user.id:
            raise PermissionError("Only the customer can accept this bill")
        assert_payable(booking, Payment.Purpose.FINAL)
        if booking.status not in (Booking.Status.WAITING_APPROVAL, Booking.Status.PAYMENT_PENDING):
            raise ValueError("There is no bill to accept now")
        if booking.total_amount <= 0 or booking.amount_due > 0:
            raise ValueError("The advance does not cover this bill. Pay the rest first.")
        PaymentService._close_paid_bill(booking, user, booking.total_amount)
        open_refund_for_extra_advance(booking)
        update_earnings(booking)
        return booking

    @staticmethod
    def _finalize_captured(payment: Payment, user) -> Payment:
        booking = Booking.objects.select_for_update().get(pk=payment.booking_id)
        payment.booking = booking
        job_paid = False
        if payment.purpose == Payment.Purpose.ADVANCE:
            booking.advance_paid += payment.amount
            booking.save(update_fields=["advance_paid", "updated_at"])
        else:
            booking.advance_paid += payment.amount
            booking.save(update_fields=["advance_paid", "updated_at"])
            # Money for an older, lower bill counts as part payment; the job stays open.
            job_paid = (
                booking.status
                in (
                    Booking.Status.PAYMENT_PENDING,
                    Booking.Status.COMPLETED,
                    Booking.Status.WAITING_APPROVAL,
                )
                and booking.amount_due <= 0
                and not booking.bill_change_pending
                and not booking.cancellation_return_pending
            )
            if job_paid:
                PaymentService._close_paid_bill(booking, user, payment.amount)

        if booking.status in DEAD_STATUSES:
            # Confirmed after the job was already rejected or cancelled.
            open_refund_for_dead_booking(booking)
        update_earnings(booking)

        PaymentService.generate_invoice_pdf(payment)
        return payment

    @staticmethod
    def create_order(booking: Booking, customer, purpose: str = Payment.Purpose.FINAL) -> Payment:
        assert_payable(booking, purpose)
        client = get_razorpay_client()
        if not client and not settings.ALLOW_TEST_PAYMENTS:
            raise ValueError("Online payment is not available. Please pay by UPI.")
        amount = PaymentService.amount_to_pay(booking, purpose)
        amount_paise = int(amount * 100)

        payment = Payment.objects.create(
            booking=booking,
            customer=customer,
            amount=amount,
            purpose=purpose,
            method=Payment.Method.RAZORPAY,
            status=Payment.Status.CREATED,
            created_by=customer,
        )

        if client:
            order = client.order.create(
                {
                    "amount": amount_paise,
                    "currency": "INR",
                    "receipt": f"{booking.booking_number}-{payment.id}",
                    "notes": {
                        "booking_id": str(booking.id),
                        "payment_id": str(payment.id),
                        "purpose": purpose,
                    },
                }
            )
            payment.razorpay_order_id = order["id"]
            payment.status = Payment.Status.PENDING
            payment.save(update_fields=["razorpay_order_id", "status", "updated_at"])
        else:
            # Test mode without Razorpay keys (ALLOW_TEST_PAYMENTS)
            payment.razorpay_order_id = f"order_dev_{payment.id}"
            payment.status = Payment.Status.PENDING
            payment.metadata = {"dev_mode": True}
            payment.save(update_fields=["razorpay_order_id", "status", "metadata", "updated_at"])
            logger.warning("Razorpay keys missing — using dev order %s", payment.razorpay_order_id)

        return payment

    @staticmethod
    def verify_signature(order_id: str, payment_id: str, signature: str) -> bool:
        if order_id.startswith("order_dev_"):
            # No money moved: valid only on a test server that has no real keys.
            return settings.ALLOW_TEST_PAYMENTS and not get_razorpay_client()
        if not settings.RAZORPAY_KEY_SECRET:
            return False
        secret = settings.RAZORPAY_KEY_SECRET.encode()
        msg = f"{order_id}|{payment_id}".encode()
        expected = hmac.new(secret, msg, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)

    @staticmethod
    @transaction.atomic
    def confirm_payment(
        *,
        order_id: str,
        payment_id: str,
        signature: str,
        user,
    ) -> Payment:
        payment = Payment.objects.select_for_update(of=("self",)).select_related("booking").get(
            razorpay_order_id=order_id
        )
        if payment.customer_id != user.id and user.role != "admin":
            raise PermissionError("Not allowed")
        if payment.status not in (Payment.Status.CREATED, Payment.Status.PENDING):
            # Counting one payment twice would also refund it twice.
            raise ValueError("This payment is already processed")
        if not PaymentService.verify_signature(order_id, payment_id, signature):
            payment.status = Payment.Status.FAILED
            payment.save(update_fields=["status"])
            raise ValueError("Invalid payment signature")

        payment.razorpay_payment_id = payment_id
        payment.razorpay_signature = signature
        payment.status = Payment.Status.CAPTURED
        payment.invoice_number = f"INV-{payment.booking.booking_number}-{payment.id}"
        payment.save()
        return PaymentService._finalize_captured(payment, user)

    @staticmethod
    @transaction.atomic
    def create_upi_payment(booking: Booking, customer, purpose: str, channel: str) -> dict:
        method = PaymentService.UPI_METHODS.get(channel)
        if not method:
            raise ValueError("Invalid UPI channel")
        booking = Booking.active.select_related("mechanic", "mechanic__user").get(pk=booking.pk)
        if not booking.mechanic_id:
            raise ValueError("No mechanic assigned on this booking")
        assert_payable(booking, purpose)
        mechanic = booking.mechanic
        vpa = (mechanic.upi_id or "").strip()
        if not vpa:
            raise ValueError("Mechanic has not set a UPI ID yet")

        amount = PaymentService.amount_to_pay(booking, purpose)
        payee = (mechanic.upi_display_name or mechanic.user.full_name or "Mechanic").strip()
        note = f"{booking.booking_number} {purpose}"

        if Payment.active.filter(
            booking=booking,
            purpose=purpose,
            method__in=PaymentService.UPI_METHODS.values(),
            status=Payment.Status.PENDING,
            customer_reported_at__isnull=False,
        ).exists():
            raise ValueError("You already reported this payment. Wait for the confirmation.")

        existing = (
            Payment.active.filter(
                booking=booking,
                customer=customer,
                purpose=purpose,
                method=method,
                status=Payment.Status.PENDING,
            )
            .order_by("-created_at")
            .first()
        )
        if existing:
            payment = existing
            payment.amount = amount
            payment.save(update_fields=["amount", "updated_at"])
        else:
            payment = Payment.objects.create(
                booking=booking,
                customer=customer,
                amount=amount,
                purpose=purpose,
                method=method,
                status=Payment.Status.PENDING,
                created_by=customer,
            )
            payment.razorpay_order_id = f"upi_{payment.id}"
            payment.save(update_fields=["razorpay_order_id", "updated_at"])

        upi_uri = build_upi_pay_uri(vpa=vpa, payee_name=payee, amount=amount, transaction_note=note)
        return {
            "payment": payment,
            "upi_id": vpa,
            "payee_name": payee,
            "upi_uri": upi_uri,
            "amount": amount,
        }

    @staticmethod
    @transaction.atomic
    def report_upi_payment(payment: Payment, user) -> Payment:
        if payment.customer_id != user.id:
            raise PermissionError("Not allowed")
        if payment.method not in PaymentService.UPI_METHODS.values():
            raise ValueError("Not a UPI payment")
        if payment.status != Payment.Status.PENDING:
            raise ValueError("Payment is not awaiting confirmation")
        if payment.customer_reported_at:
            # Reporting again must not restart the workshop's deadline.
            raise ValueError("You already reported this payment. Wait for the confirmation.")
        if payment.purpose != Payment.Purpose.ADVANCE and payment.booking.bill_change_pending:
            raise ValueError("The bill changed. Accept the new bill before reporting a payment.")
        payment.customer_reported_at = timezone.now()
        payment.confirm_due_at = payment.customer_reported_at + confirm_timeout()
        payment.save(update_fields=["customer_reported_at", "confirm_due_at", "updated_at"])
        due = timezone.localtime(payment.confirm_due_at).strftime("%d %b, %I:%M %p")

        from apps.notifications.services import notify_user

        if payment.booking.mechanic:
            notify_user(
                payment.booking.mechanic.user,
                title="Customer reported UPI payment",
                body=f"{payment.booking.booking_number}: ₹{payment.amount} — please confirm receipt "
                f"by {due}. After that an admin will decide.",
                data={
                    "booking_id": payment.booking_id,
                    "payment_id": payment.id,
                    "event": "payment_confirm_due",
                    "screen": "billing",
                },
            )
        return payment

    @staticmethod
    @transaction.atomic
    def confirm_upi_payment(payment: Payment, user) -> Payment:
        booking = Booking.active.select_related("mechanic").get(pk=payment.booking_id)
        if not booking.mechanic_id or booking.mechanic.user_id != user.id:
            if user.role != "admin" and not user.is_staff:
                raise PermissionError("Only the assigned mechanic can confirm this payment")
        payment = PaymentService.capture_reported_upi(payment.pk, user)
        close_dispute(payment, user, confirmed=True, note="Confirmed by the workshop")
        return payment

    @staticmethod
    def lock_payment(payment_id: int) -> Payment:
        return (
            Payment.active.select_for_update(of=("self",))
            .select_related("booking")
            .get(pk=payment_id)
        )

    @staticmethod
    @transaction.atomic
    def capture_reported_upi(payment_id: int, user) -> Payment:
        """Shared by the workshop's confirmation and an admin's dispute decision."""
        payment = PaymentService.lock_payment(payment_id)
        booking = payment.booking
        if payment.status != Payment.Status.PENDING:
            raise ValueError("Payment is not pending")
        if payment.method not in PaymentService.UPI_METHODS.values():
            raise ValueError("Not a UPI payment")
        if not payment.customer_reported_at:
            raise ValueError("Customer has not marked payment as sent yet")

        payment.status = Payment.Status.CAPTURED
        payment.razorpay_payment_id = payment.razorpay_payment_id or f"upi_confirmed_{payment.id}"
        payment.invoice_number = f"INV-{booking.booking_number}-{payment.id}"
        payment.save()
        return PaymentService._finalize_captured(payment, user)

    @staticmethod
    def generate_invoice_pdf(payment: Payment) -> Payment:
        pdf_bytes = build_invoice_pdf(payment)
        payment.invoice_pdf.save(
            f"{payment.invoice_number or payment.id}.pdf",
            ContentFile(pdf_bytes),
            save=True,
        )
        return payment

    @staticmethod
    @transaction.atomic
    def refund(
        payment: Payment,
        amount: Decimal | None = None,
        admin=None,
        *,
        reference: str = "",
        request_id: int | None = None,
    ) -> Payment:
        # Refund request first, then payment: the same lock order as the customer's confirmation.
        refund_request = lock_open_refund(payment.booking_id)
        if request_id and (not refund_request or refund_request.pk != request_id):
            raise ValueError("This refund is already closed")
        payment = PaymentService.lock_payment(payment.pk)
        if payment.status not in (Payment.Status.CAPTURED, Payment.Status.PARTIALLY_REFUNDED):
            raise ValueError("Only a received payment can be refunded")
        left = payment.amount - payment.refund_amount
        amount = left if amount is None else amount
        if amount <= 0 or amount > left:
            raise ValueError(f"The refund must be between ₹0.01 and ₹{left}")

        client = get_razorpay_client()
        if payment.method != Payment.Method.RAZORPAY:
            # UPI money went straight to the workshop: Razorpay has nothing to send back.
            payment.refund_id = reference or f"upi_manual_{payment.id}"
        elif client and not (payment.razorpay_order_id or "").startswith("order_dev_"):
            try:
                refund = client.payment.refund(
                    payment.razorpay_payment_id, {"amount": int(amount * 100)}
                )
            except Exception as exc:
                logger.exception("Razorpay refund failed for payment %s", payment.id)
                raise ValueError(
                    "Razorpay did not confirm this refund. "
                    "Check the Razorpay dashboard before trying again."
                ) from exc
            payment.refund_id = refund.get("id", "")
        else:
            payment.refund_id = f"rfnd_dev_{payment.id}"
        payment.refund_amount += amount
        payment.status = (
            Payment.Status.REFUNDED
            if payment.refund_amount >= payment.amount
            else Payment.Status.PARTIALLY_REFUNDED
        )
        payment.updated_by = admin
        payment.save()
        settle_with_admin_refund(refund_request, amount, admin, reference)
        update_earnings(payment.booking)
        return payment
