from django.conf import settings
from django.db import models

from apps.core.models import ActiveManager, TimeStampedModel


class Bike(TimeStampedModel):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bikes",
    )
    brand = models.CharField(max_length=100)
    model = models.CharField(max_length=100)
    year = models.PositiveIntegerField()
    registration_number = models.CharField(max_length=20, db_index=True)
    color = models.CharField(max_length=50, blank=True)
    fuel_type = models.CharField(
        max_length=20,
        choices=[
            ("petrol", "Petrol"),
            ("electric", "Electric"),
            ("hybrid", "Hybrid"),
        ],
        default="petrol",
    )
    odometer_km = models.PositiveIntegerField(null=True, blank=True)
    photo = models.ImageField(upload_to="bikes/", null=True, blank=True)
    is_primary = models.BooleanField(default=False)
    notes = models.TextField(blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        unique_together = ("owner", "registration_number")
        indexes = [
            models.Index(fields=["owner", "is_deleted"]),
        ]

    def __str__(self):
        return f"{self.brand} {self.model} ({self.registration_number})"


class Car(TimeStampedModel):
    class Segment(models.TextChoices):
        HATCHBACK = "hatchback", "Hatchback"
        SEDAN = "sedan", "Sedan"
        SUV = "suv", "SUV"
        MUV = "muv", "MUV / MPV"
        LUXURY = "luxury", "Luxury"
        OTHER = "other", "Other"

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="cars",
    )
    brand = models.CharField(max_length=100)
    model = models.CharField(max_length=100)
    variant = models.CharField(max_length=100, blank=True)
    vin = models.CharField("chassis number (VIN)", max_length=17, blank=True)
    year = models.PositiveIntegerField()
    registration_number = models.CharField(max_length=20, db_index=True)
    color = models.CharField(max_length=50, blank=True)
    segment = models.CharField(max_length=20, choices=Segment.choices, default=Segment.SEDAN)
    fuel_type = models.CharField(
        max_length=20,
        choices=[
            ("petrol", "Petrol"),
            ("diesel", "Diesel"),
            ("cng", "CNG"),
            ("electric", "Electric"),
            ("hybrid", "Hybrid"),
        ],
        default="petrol",
    )
    odometer_km = models.PositiveIntegerField(null=True, blank=True)
    photo = models.ImageField(upload_to="cars/", null=True, blank=True)
    is_primary = models.BooleanField(default=False)
    notes = models.TextField(blank=True)

    objects = models.Manager()
    active = ActiveManager()

    class Meta:
        unique_together = ("owner", "registration_number")
        indexes = [
            models.Index(fields=["owner", "is_deleted"]),
        ]

    def __str__(self):
        return f"{self.brand} {self.model} ({self.registration_number})"
