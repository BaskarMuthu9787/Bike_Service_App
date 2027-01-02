from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import ActiveManager, TimeStampedModel


class MechanicProfile(TimeStampedModel):
    class ApprovalStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        SUSPENDED = "suspended", "Suspended"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="mechanic_profile",
    )
    experience_years = models.PositiveSmallIntegerField(default=0)
    bio = models.TextField(blank=True)
    specialties = models.JSONField(default=list, blank=True)
    service_areas = models.JSONField(default=list, blank=True)  # list of locality names
    service_radius_km = models.FloatField(default=10.0)
    base_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    base_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    current_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    current_longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    serves_bike = models.BooleanField(default=True, db_index=True)
    serves_car = models.BooleanField(default=False, db_index=True)
    requested_vehicle = models.CharField(
        max_length=10,
        blank=True,
        choices=[("bike", "Bike"), ("car", "Car")],
        help_text="An approved mechanic asked to repair this too. An admin decides.",
    )
    is_online = models.BooleanField(default=False, db_index=True)
    last_seen_at = models.DateTimeField(null=True, blank=True, db_index=True)
    location_updated_at = models.DateTimeField(null=True, blank=True)
    approval_status = models.CharField(
        max_length=20,
        choices=ApprovalStatus.choices,
        default=ApprovalStatus.PENDING,
        db_index=True,
    )
    rejection_reason = models.TextField(blank=True)
    aadhaar_number = models.CharField(max_length=20, blank=True)
    license_number = models.CharField(max_length=50, blank=True)
    document_id_proof = models.FileField(upload_to="mechanic_docs/", null=True, blank=True)
    document_address_proof = models.FileField(upload_to="mechanic_docs/", null=True, blank=True)
    rating_avg = models.DecimalField(max_digits=3, decimal_places=2, default=0)
    rating_count = models.PositiveIntegerField(default=0)
    jobs_completed = models.PositiveIntegerField(default=0)
    total_earnings = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    upi_id = models.CharField(max_length=100, blank=True, help_text="UPI VPA e.g. name@paytm")
    upi_display_name = models.CharField(max_length=120, blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        indexes = [
            models.Index(fields=["is_online", "approval_status"]),
        ]

    def __str__(self):
        return f"Mechanic: {self.user}"

    @staticmethod
    def presence_cutoff():
        return timezone.now() - timedelta(minutes=settings.MECHANIC_ONLINE_TIMEOUT_MINUTES)

    @property
    def position(self):
        """Where to measure from: fresh GPS, otherwise the workshop. Never an old GPS point."""
        fresh = self.location_updated_at and self.location_updated_at >= self.presence_cutoff()
        if fresh and self.current_latitude is not None and self.current_longitude is not None:
            return self.current_latitude, self.current_longitude
        if self.base_latitude is not None and self.base_longitude is not None:
            return self.base_latitude, self.base_longitude
        return None

    @property
    def is_available(self):
        return (
            self.is_online
            and bool(self.last_seen_at and self.last_seen_at >= self.presence_cutoff())
            and self.approval_status == self.ApprovalStatus.APPROVED
            and not self.is_deleted
        )


class ServiceCategory(TimeStampedModel):
    name = models.CharField(max_length=100, unique=True)
    code = models.SlugField(unique=True)
    description = models.TextField(blank=True)
    base_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    icon = models.CharField(max_length=50, blank=True)
    is_active = models.BooleanField(default=True)
    estimated_minutes = models.PositiveIntegerField(default=60)
    requires_pickup = models.BooleanField(default=False)

    objects = models.Manager()
    active = ActiveManager()

    def __str__(self):
        return self.name


class MechanicWorkshopMember(TimeStampedModel):
    """Colleague linked to a mechanic owner's workshop (pickup/return runs only)."""

    owner_profile = models.ForeignKey(
        MechanicProfile,
        on_delete=models.CASCADE,
        related_name="workshop_members",
    )
    member_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="workshop_memberships",
    )
    display_name = models.CharField(max_length=120)
    phone = models.CharField(max_length=15, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    available_for_runs = models.BooleanField(
        default=True,
        db_index=True,
        help_text="When false, owner should not assign new pickup/return legs (e.g. off today).",
    )

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["owner_profile", "member_user"],
                name="uniq_workshop_member_per_owner",
            ),
        ]
        indexes = [
            models.Index(fields=["owner_profile", "is_active"]),
            models.Index(fields=["member_user", "is_active"]),
        ]

    def __str__(self):
        return f"{self.display_name} → {self.owner_profile}"
