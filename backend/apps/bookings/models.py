from django.conf import settings
from django.db import models

from apps.core.models import ActiveManager, TimeStampedModel


class Booking(TimeStampedModel):
    class ServiceType(models.TextChoices):
        GENERAL = "general_service", "General Service"
        BREAKDOWN = "breakdown", "Breakdown"
        PUNCTURE = "puncture", "Puncture"
        BATTERY = "battery", "Battery"
        ENGINE = "engine", "Engine"
        BRAKE = "brake", "Brake"
        OIL_CHANGE = "oil_change", "Oil Change"
        CHAIN = "chain", "Chain"
        CLUTCH = "clutch", "Clutch"
        ACCIDENT = "accident_repair", "Accident Repair"
        PICKUP = "pickup_service", "Pickup Service"
        CUSTOM = "custom", "Custom"

    class ServiceMode(models.TextChoices):
        PICKUP = "pickup", "Pickup from customer"
        WORKSHOP_VISIT = "workshop_visit", "Customer visits workshop"

    class Status(models.TextChoices):
        REQUESTED = "requested", "Requested"
        ACCEPTED = "accepted", "Accepted"
        ON_THE_WAY = "on_the_way", "On The Way"
        VEHICLE_PICKED_UP = "vehicle_picked_up", "Vehicle Picked Up"
        IN_SERVICE = "in_service", "In Service"
        WAITING_APPROVAL = "waiting_approval", "Waiting for Customer Approval"
        COMPLETED = "completed", "Completed"
        PAYMENT_PENDING = "payment_pending", "Payment Pending"
        PAID = "paid", "Paid"
        CLOSED = "closed", "Closed"
        REJECTED = "rejected", "Rejected"
        CANCELLED = "cancelled", "Cancelled"

    booking_number = models.CharField(max_length=32, unique=True, db_index=True)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bookings",
    )
    bike = models.ForeignKey("bikes.Bike", on_delete=models.PROTECT, related_name="bookings")
    mechanic = models.ForeignKey(
        "mechanics.MechanicProfile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="bookings",
    )
    service_type = models.CharField(max_length=40, choices=ServiceType.choices)
    issue_description = models.TextField()
    status = models.CharField(
        max_length=30,
        choices=Status.choices,
        default=Status.REQUESTED,
        db_index=True,
    )
    address_line = models.CharField(max_length=255)
    landmark = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100, default="Chennai")
    pincode = models.CharField(max_length=10, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6)
    longitude = models.DecimalField(max_digits=9, decimal_places=6)
    scheduled_at = models.DateTimeField(null=True, blank=True)
    service_mode = models.CharField(
        max_length=20,
        choices=ServiceMode.choices,
        default=ServiceMode.PICKUP,
        db_index=True,
    )
    is_immediate = models.BooleanField(default=True)
    requires_pickup = models.BooleanField(default=False)
    labour_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    parts_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    gst_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    platform_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    advance_paid = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    customer_notes = models.TextField(blank=True)
    mechanic_notes = models.TextField(blank=True)
    cancellation_reason = models.TextField(blank=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["customer", "status"]),
            models.Index(fields=["mechanic", "status"]),
            models.Index(fields=["status", "scheduled_at"]),
        ]

    def __str__(self):
        return self.booking_number

    @property
    def amount_due(self):
        return max(self.total_amount - self.advance_paid, 0)


class BookingMedia(TimeStampedModel):
    class MediaType(models.TextChoices):
        ISSUE = "issue", "Issue"
        BEFORE = "before", "Before Service"
        AFTER = "after", "After Service"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="media")
    file = models.FileField(upload_to="booking_media/")
    media_type = models.CharField(max_length=20, choices=MediaType.choices, default=MediaType.ISSUE)
    caption = models.CharField(max_length=255, blank=True)

    objects = models.Manager()
    active = ActiveManager()


class BookingStatusHistory(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="status_history")
    from_status = models.CharField(max_length=30, blank=True)
    to_status = models.CharField(max_length=30)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        on_delete=models.SET_NULL,
    )
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]


class EstimateLineItem(TimeStampedModel):
    class ItemType(models.TextChoices):
        LABOUR = "labour", "Labour"
        PART = "part", "Spare Part"
        OTHER = "other", "Other"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="estimate_items")
    item_type = models.CharField(max_length=20, choices=ItemType.choices)
    description = models.CharField(max_length=255)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    total_price = models.DecimalField(max_digits=10, decimal_places=2)

    objects = models.Manager()
    active = ActiveManager()
