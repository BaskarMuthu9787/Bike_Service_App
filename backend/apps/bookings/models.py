from django.conf import settings
from django.db import models

from apps.core.models import ActiveManager, TimeStampedModel

from .upload_paths import booking_media_upload_to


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
        # Car-specific
        PERIODIC = "periodic_service", "Periodic Service"
        AC_SERVICE = "ac_service", "AC Service"
        CAR_BREAKDOWN = "car_breakdown", "Breakdown / Tow"
        DENTING = "denting_painting", "Denting & Painting"
        CAR_ELECTRICAL = "car_electrical", "Electrical"
        TYRE_ALIGNMENT = "tyre_alignment", "Tyre & Wheel Alignment"

    class Vertical(models.TextChoices):
        BIKE = "bike", "Bike"
        CAR = "car", "Car"

    class ServiceMode(models.TextChoices):
        PICKUP = "pickup", "Pickup from customer"
        WORKSHOP_VISIT = "workshop_visit", "Customer visits workshop"

    class DropMode(models.TextChoices):
        WORKSHOP_PICKUP = "workshop_pickup", "Customer collects from workshop"
        RETURN_TO_PICKUP = "return_to_pickup", "Drop at original pickup address"
        RETURN_TO_CUSTOM = "return_to_custom", "Drop at another address"

    class Status(models.TextChoices):
        REQUESTED = "requested", "Requested"
        ACCEPTED = "accepted", "Accepted"
        ON_THE_WAY = "on_the_way", "On The Way"
        VEHICLE_PICKED_UP = "vehicle_picked_up", "Vehicle Picked Up"
        ON_THE_WAY_TO_WORKSHOP = "on_the_way_to_workshop", "On the way to workshop"
        IN_SERVICE = "in_service", "In Service"
        AWAITING_REPAIR_APPROVAL = "awaiting_repair_approval", "Awaiting repair approval"
        REPAIR_FINISHED = "repair_finished", "Repair finished"
        WAITING_APPROVAL = "waiting_approval", "Waiting for Customer Approval"
        COMPLETED = "completed", "Completed"
        PAYMENT_PENDING = "payment_pending", "Payment Pending"
        PAID = "paid", "Paid"
        RETURN_FROM_WORKSHOP = "return_from_workshop", "Collecting from workshop"
        RETURN_ON_THE_WAY = "return_on_the_way", "Return delivery on the way"
        RETURN_DELIVERED = "return_delivered", "Handed over to customer"
        CLOSED = "closed", "Closed"
        REJECTED = "rejected", "Rejected"
        TIMED_OUT = "timed_out", "Timed out"
        CANCELLED = "cancelled", "Cancelled"

    booking_number = models.CharField(max_length=32, unique=True, db_index=True)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bookings",
    )
    vertical = models.CharField(
        max_length=10,
        choices=Vertical.choices,
        default=Vertical.BIKE,
        db_index=True,
    )
    bike = models.ForeignKey(
        "bikes.Bike",
        on_delete=models.PROTECT,
        related_name="bookings",
        null=True,
        blank=True,
    )
    car = models.ForeignKey(
        "bikes.Car",
        on_delete=models.PROTECT,
        related_name="bookings",
        null=True,
        blank=True,
    )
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
    estimated_days = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        help_text="Typical turnaround for multi-day car jobs",
    )
    requires_pickup = models.BooleanField(default=False)
    # Doorstep pickup logistics (service_mode=pickup only)
    pickup_distance_km = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    drop_distance_km = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    pickup_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    drop_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    drop_mode = models.CharField(
        max_length=30,
        choices=DropMode.choices,
        blank=True,
        default="",
        db_index=True,
    )
    drop_address_line = models.CharField(max_length=255, blank=True)
    drop_landmark = models.CharField(max_length=255, blank=True)
    drop_city = models.CharField(max_length=100, blank=True)
    drop_pincode = models.CharField(max_length=10, blank=True)
    drop_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    drop_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    drop_contact_name = models.CharField(max_length=120, blank=True)
    drop_contact_phone = models.CharField(max_length=20, blank=True)
    return_trip_started_at = models.DateTimeField(null=True, blank=True)
    trip_share_url = models.URLField(max_length=512, blank=True)
    trip_share_updated_at = models.DateTimeField(null=True, blank=True)

    class TripShareLeg(models.TextChoices):
        PICKUP = "pickup", "Pickup leg"
        RETURN = "return", "Return leg"

    trip_share_leg = models.CharField(
        max_length=20,
        choices=TripShareLeg.choices,
        blank=True,
        default="",
    )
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
    cancellation_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    cancellation_return_pending = models.BooleanField(default=False, db_index=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="bookings_cancelled",
    )
    inspection_only = models.BooleanField(
        default=False,
        help_text="Customer deferred every repair; the bill is the inspection fee.",
    )
    bill_change_pending = models.BooleanField(
        default=False,
        help_text="Owner raised the bill after sending it; customer must accept before paying.",
    )
    accepted_bill = models.JSONField(
        default=dict,
        blank=True,
        help_text="Total and items the customer was last sent or accepted.",
    )
    rejection_reason = models.TextField(blank=True)
    request_expires_at = models.DateTimeField(null=True, blank=True, db_index=True)
    workshop_earned = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0,
        help_text="Part of the workshop's total earnings that came from this booking.",
    )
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
            models.Index(fields=["vertical", "status"]),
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
        HANDOVER = "handover", "Handover proof"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="media")
    handover = models.ForeignKey(
        "bookings.HandoverRecord",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="photos",
    )
    file = models.FileField(upload_to=booking_media_upload_to)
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


class BookingRepairOption(TimeStampedModel):
    """Mechanic inspection list — customer approves subset before repair work."""

    class WorkType(models.TextChoices):
        OIL_CHANGE = "oil_change", "Engine oil change"
        CHAIN_SPROCKET = "chain_sprocket", "Chain & sprocket kit"
        BRAKE_SHOES = "brake_shoes", "Brake shoes / pads"
        CLUTCH_PLATES = "clutch_plates", "Clutch plate set"
        OIL_FILTER = "oil_filter", "Oil filter / drum service"
        AIR_FILTER = "air_filter", "Air filter"
        SPARK_PLUG = "spark_plug", "Spark plug"
        BATTERY = "battery", "Battery"
        # Car only
        AC_REPAIR = "ac_repair", "AC repair / gas filling"
        SUSPENSION = "suspension", "Suspension / shock absorber"
        WHEEL_ALIGNMENT = "wheel_alignment", "Wheel alignment & balancing"
        TYRE = "tyre", "Tyre"
        STEERING = "steering", "Steering"
        COOLING = "cooling", "Radiator & coolant"
        ENGINE_REPAIR = "engine_repair", "Engine repair"
        ELECTRICAL = "electrical", "Electrical & lights"
        DENT_PAINT = "dent_paint", "Denting & painting"
        CUSTOM = "custom", "Other"

    class Decision(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        DEFERRED = "deferred", "Deferred (do later)"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="repair_options")
    work_type = models.CharField(max_length=40, choices=WorkType.choices)
    description = models.CharField(max_length=255, blank=True)
    labour_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    parts_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    customer_decision = models.CharField(
        max_length=20,
        choices=Decision.choices,
        default=Decision.PENDING,
        db_index=True,
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="repair_options_decided",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        indexes = [
            models.Index(
                fields=["booking", "customer_decision"],
                name="bookings_br_bk_dec_idx",
            )
        ]

    @property
    def line_total(self):
        return self.labour_amount + self.parts_amount

    def display_label(self) -> str:
        if self.work_type == self.WorkType.CUSTOM and self.description:
            return self.description
        return self.get_work_type_display() + (f" — {self.description}" if self.description else "")


class CarShowroom(TimeStampedModel):
    """A brand's showroom or service centre that sells parts. Shown on the map of a car job."""

    ref = models.CharField(max_length=60, unique=True, null=True, blank=True)
    name = models.CharField(max_length=120)
    brand = models.CharField(max_length=60)
    brand_key = models.CharField(max_length=60, db_index=True, editable=False)
    phone = models.CharField(max_length=20, blank=True)
    address = models.CharField(max_length=255, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6)
    longitude = models.DecimalField(max_digits=9, decimal_places=6)
    approximate = models.BooleanField(default=False, help_text="The pin is on the street or area, not the building")
    hours = models.CharField(max_length=80, blank=True, help_text="Opening hours, e.g. Mon-Sat 9 to 6")
    photo = models.ImageField(upload_to="car_showrooms/", null=True, blank=True)
    published = models.BooleanField(default=True, help_text="Off until an admin approves a new showroom")
    added_by = models.ForeignKey(
        "mechanics.MechanicProfile",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="added_showrooms",
        help_text="Empty = every garage sees it",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["brand", "name"]

    def save(self, *args, **kwargs):
        from .car_showrooms import brand_key

        self.brand_key = brand_key(self.brand)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.brand}: {self.name}"


class CarShowroomStaff(TimeStampedModel):
    """A showroom's login. It works only after an admin checked that the person belongs there."""

    class ApprovalStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="car_showroom_staff"
    )
    showroom = models.ForeignKey(CarShowroom, on_delete=models.CASCADE, related_name="staff")
    approval_status = models.CharField(
        max_length=20, choices=ApprovalStatus.choices, default=ApprovalStatus.PENDING, db_index=True
    )
    rejection_reason = models.CharField(max_length=200, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    def __str__(self):
        return f"{self.user} at {self.showroom}"


class CarPart(TimeStampedModel):
    """A part the garage buys from a showroom for one car job."""

    class Status(models.TextChoices):
        ASKING = "asking", "Asking prices"
        ORDERED = "ordered", "Ordered"
        COLLECTED = "collected", "Collected from the showroom"
        ARRIVED = "arrived", "Arrived"
        CANCELLED = "cancelled", "Cancelled"

    class Collect(models.TextChoices):
        GARAGE = "garage", "Garage collects it"
        CUSTOMER = "customer", "Car owner collects and pays the showroom"
        DELIVERY = "delivery", "Showroom delivers it"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="car_parts")
    name = models.CharField(max_length=120)
    part_number = models.CharField(max_length=60, blank=True)
    quantity = models.PositiveSmallIntegerField(default=1)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ASKING)
    chosen_quote = models.ForeignKey(
        "CarPartQuote", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    repair_option = models.ForeignKey(
        BookingRepairOption, on_delete=models.SET_NULL, null=True, blank=True, related_name="car_parts"
    )
    listed_quote = models.ForeignKey(
        "CarPartQuote",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
        help_text="The quote in the repair list the customer saw.",
    )
    collect_by = models.CharField(max_length=20, choices=Collect.choices, default=Collect.GARAGE)
    listed_collect_by = models.CharField(max_length=20, choices=Collect.choices, blank=True)
    collect_km = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    collect_fee = models.DecimalField(
        max_digits=10, decimal_places=2, default=0, help_text="One trip for all parts from one showroom"
    )
    run = models.ForeignKey(
        "BookingLegAssignment", on_delete=models.SET_NULL, null=True, blank=True, related_name="car_parts"
    )
    expected_on = models.DateField(null=True, blank=True)
    reminded_for = models.DateField(null=True, blank=True)
    ordered_at = models.DateTimeField(null=True, blank=True)
    arrived_at = models.DateTimeField(null=True, blank=True)
    bill_number = models.CharField(max_length=60, blank=True, help_text="Number on the showroom's bill")
    ready_at = models.DateTimeField(null=True, blank=True, help_text="The showroom says it can be collected")
    photo = models.ImageField(upload_to="car_parts/", null=True, blank=True)
    bill_photo = models.ImageField(upload_to="car_parts/", null=True, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return f"{self.name} x{self.quantity}"


class CarPartQuote(TimeStampedModel):
    """What one showroom said on the phone. Only the garage sees all of them."""

    class Kind(models.TextChoices):
        GENUINE = "genuine", "Genuine"
        OTHER_BRAND = "other_brand", "Other brand"

    part = models.ForeignKey(CarPart, on_delete=models.CASCADE, related_name="quotes")
    place = models.ForeignKey(
        CarShowroom, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    showroom = models.CharField(max_length=120)
    phone = models.CharField(max_length=20, blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2, help_text="For one piece, GST included")
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.GENUINE)
    ready_on = models.DateField(null=True, blank=True)
    note = models.CharField(max_length=200, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["price", "id"]


class CarPartAsk(TimeStampedModel):
    """The garage asked one showroom, in the app, for the price of one part."""

    class Status(models.TextChoices):
        WAITING = "waiting", "Waiting for the showroom"
        ANSWERED = "answered", "Answered"
        NO_STOCK = "no_stock", "Showroom does not have it"
        CLOSED = "closed", "No longer needed"

    part = models.ForeignKey(CarPart, on_delete=models.CASCADE, related_name="asks")
    showroom = models.ForeignKey(CarShowroom, on_delete=models.CASCADE, related_name="asks")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.WAITING, db_index=True)
    quote = models.OneToOneField(
        CarPartQuote, on_delete=models.SET_NULL, null=True, blank=True, related_name="ask"
    )
    answered_at = models.DateTimeField(null=True, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        ordering = ["-created_at"]
        unique_together = [("part", "showroom")]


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


class BookingLegAssignment(TimeStampedModel):
    """Delegate pickup or return leg to a workshop colleague (pickup service_mode only)."""

    class Leg(models.TextChoices):
        PICKUP_INBOUND = "pickup_inbound", "Pickup from customer"
        RETURN_OUTBOUND = "return_outbound", "Return to customer"
        PARTS_COLLECT = "parts_collect", "Collect parts from showroom"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACTIVE = "active", "Active"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="leg_assignments")
    leg = models.CharField(max_length=30, choices=Leg.choices, db_index=True)
    assigned_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="booking_leg_assignments",
    )
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="booking_legs_assigned",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    payout_amount = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0,
        help_text="Runner share credited when the leg is completed.",
    )
    payout_paid_at = models.DateTimeField(null=True, blank=True)
    payout_paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="leg_payouts_confirmed",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        indexes = [
            models.Index(fields=["booking", "leg", "status"]),
            models.Index(fields=["assigned_user", "status"]),
        ]


class HandoverRecord(TimeStampedModel):
    """Proof that the vehicle changed hands: photos, odometer, fuel and customer OTP."""

    class Leg(models.TextChoices):
        PICKUP = "pickup", "Pickup from customer"
        RETURN = "return", "Return to customer"

    class FuelLevel(models.TextChoices):
        EMPTY = "empty", "Empty / reserve"
        QUARTER = "quarter", "1/4"
        HALF = "half", "1/2"
        THREE_QUARTER = "three_quarter", "3/4"
        FULL = "full", "Full"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="handovers")
    leg = models.CharField(max_length=10, choices=Leg.choices)
    odometer_km = models.PositiveIntegerField()
    fuel_level = models.CharField(max_length=20, choices=FuelLevel.choices)
    otp_hash = models.CharField(max_length=128, blank=True)
    otp_sent_at = models.DateTimeField(null=True, blank=True)
    otp_expires_at = models.DateTimeField(null=True, blank=True)
    otp_attempts = models.PositiveSmallIntegerField(default=0)
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="handovers_verified",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["booking", "leg"], name="uniq_handover_per_booking_leg"),
        ]
