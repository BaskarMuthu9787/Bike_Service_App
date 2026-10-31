from django.conf import settings
from django.db import models

from apps.core.models import ActiveManager, TimeStampedModel


class Payment(TimeStampedModel):
    class Status(models.TextChoices):
        CREATED = "created", "Created"
        PENDING = "pending", "Pending"
        AUTHORIZED = "authorized", "Authorized"
        CAPTURED = "captured", "Captured"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially Refunded"

    class Purpose(models.TextChoices):
        ADVANCE = "advance", "Advance"
        FINAL = "final", "Final"
        FULL = "full", "Full"

    class Method(models.TextChoices):
        RAZORPAY = "razorpay", "Razorpay"
        UPI_GPAY = "upi_gpay", "Google Pay"
        UPI_PHONEPE = "upi_phonepe", "PhonePe"
        UPI_PAYTM = "upi_paytm", "Paytm"

    booking = models.ForeignKey("bookings.Booking", on_delete=models.CASCADE, related_name="payments")
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="payments")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="INR")
    purpose = models.CharField(max_length=20, choices=Purpose.choices, default=Purpose.FINAL)
    method = models.CharField(
        max_length=20,
        choices=Method.choices,
        default=Method.RAZORPAY,
        blank=True,
    )
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.CREATED)
    customer_reported_at = models.DateTimeField(null=True, blank=True)
    razorpay_order_id = models.CharField(max_length=64, blank=True, db_index=True)
    razorpay_payment_id = models.CharField(max_length=64, blank=True, db_index=True)
    razorpay_signature = models.CharField(max_length=256, blank=True)
    refund_id = models.CharField(max_length=64, blank=True)
    refund_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    invoice_number = models.CharField(max_length=40, blank=True, unique=True, null=True)
    invoice_pdf = models.FileField(upload_to="invoices/", null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.razorpay_order_id or self.id} ({self.status})"


class Coupon(TimeStampedModel):
    code = models.CharField(max_length=40, unique=True)
    description = models.CharField(max_length=255, blank=True)
    discount_percent = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    max_discount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)
    valid_from = models.DateTimeField(null=True, blank=True)
    valid_to = models.DateTimeField(null=True, blank=True)
    usage_limit = models.PositiveIntegerField(null=True, blank=True)
    used_count = models.PositiveIntegerField(default=0)

    objects = models.Manager()
    active = ActiveManager()
