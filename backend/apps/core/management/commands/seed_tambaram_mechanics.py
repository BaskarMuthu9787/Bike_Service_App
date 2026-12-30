"""Approved, online bike + car mechanics in Tambaram for nearby-booking demos."""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.mechanics.models import MechanicProfile

User = get_user_model()

# Tambaram bus stand / GST Road area
TAMBARAM_LAT = 12.9249
TAMBARAM_LNG = 80.1270


def upsert_tambaram_mechanics(stdout_write=None):
    def log(msg):
        if stdout_write:
            stdout_write(msg)

    bike_user, bike_created = User.objects.get_or_create(
        email="tambaram.bike@demo.com",
        defaults={
            "role": User.Role.MECHANIC,
            "is_verified": True,
            "first_name": "Ravi",
            "last_name": "Kumar",
            "phone": "9876512345",
            "city": "Chennai",
        },
    )
    if bike_created:
        bike_user.set_password("Mechanic@123")
        bike_user.save()
        log("Created user tambaram.bike@demo.com")

    MechanicProfile.objects.update_or_create(
        user=bike_user,
        defaults={
            "experience_years": 6,
            "bio": "Doorstep bike service — Tambaram, Chrompet, Perungalathur, East Tambaram",
            "specialties": ["general_service", "breakdown", "puncture", "battery", "brake"],
            "service_areas": ["Tambaram", "Chrompet", "Perungalathur", "East Tambaram", "Guduvanchery"],
            "service_radius_km": 18,
            "base_latitude": TAMBARAM_LAT,
            "base_longitude": TAMBARAM_LNG,
            "current_latitude": TAMBARAM_LAT,
            "current_longitude": TAMBARAM_LNG,
            "is_online": True,
            "approval_status": MechanicProfile.ApprovalStatus.APPROVED,
            "upi_id": "ravitambaram@paytm",
            "upi_display_name": "Ravi Tambaram BikeCare",
            "serves_bike": True,
            "serves_car": False,
        },
    )

    car_user, car_created = User.objects.get_or_create(
        email="tambaram.car@demo.com",
        defaults={
            "role": User.Role.MECHANIC,
            "is_verified": True,
            "first_name": "Senthil",
            "last_name": "Auto",
            "phone": "9876512346",
            "city": "Chennai",
        },
    )
    if car_created:
        car_user.set_password("CarMech@123")
        car_user.save()
        log("Created user tambaram.car@demo.com")

    MechanicProfile.objects.update_or_create(
        user=car_user,
        defaults={
            "experience_years": 10,
            "bio": "Car workshop & pickup — Tambaram, Chrompet, Pallavaram, GST Road",
            "specialties": ["periodic_service", "ac_service", "car_breakdown", "brake", "battery_jump"],
            "service_areas": ["Tambaram", "Chrompet", "Pallavaram", "Guduvanchery", "Vandalur"],
            "service_radius_km": 18,
            "base_latitude": TAMBARAM_LAT + 0.004,
            "base_longitude": TAMBARAM_LNG + 0.003,
            "current_latitude": TAMBARAM_LAT + 0.004,
            "current_longitude": TAMBARAM_LNG + 0.003,
            "is_online": True,
            "approval_status": MechanicProfile.ApprovalStatus.APPROVED,
            "upi_id": "senthilauto@paytm",
            "upi_display_name": "Senthil Tambaram Motors",
            "serves_bike": False,
            "serves_car": True,
        },
    )


class Command(BaseCommand):
    help = "Seed approved online bike + car mechanics in Tambaram (nearby booking tests)"

    def handle(self, *args, **options):
        upsert_tambaram_mechanics(stdout_write=self.stdout.write)
        self.stdout.write(self.style.SUCCESS("Tambaram mechanics ready (bike + car)."))
        self.stdout.write("Bike: tambaram.bike@demo.com / Mechanic@123")
        self.stdout.write("Car:  tambaram.car@demo.com / CarMech@123")
        self.stdout.write(f"Workshop pin ~ ({TAMBARAM_LAT}, {TAMBARAM_LNG}) · radius 18 km")