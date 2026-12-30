from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

from apps.mechanics.models import MechanicProfile, ServiceCategory
from apps.notifications.models import Banner
from apps.payments.models import Coupon

User = get_user_model()

CATEGORIES = [
    ("General Service", "general_service", 499, 90, False),
    ("Breakdown", "breakdown", 299, 45, False),
    ("Puncture", "puncture", 149, 30, False),
    ("Battery", "battery", 399, 40, False),
    ("Engine", "engine", 799, 120, False),
    ("Brake", "brake", 349, 45, False),
    ("Oil Change", "oil_change", 249, 30, False),
    ("Chain", "chain", 199, 30, False),
    ("Clutch", "clutch", 599, 90, False),
    ("Accident Repair", "accident_repair", 1499, 240, True),
    ("Pickup Service", "pickup_service", 199, 60, True),
    ("Custom", "custom", 0, 60, False),
]


class Command(BaseCommand):
    help = "Seed demo data for Chennai Bike Service platform"

    def handle(self, *args, **options):
        from django.core.management import call_command

        for name, code, price, mins, pickup in CATEGORIES:
            ServiceCategory.objects.update_or_create(
                code=code,
                defaults={
                    "name": name,
                    "base_price": price,
                    "estimated_minutes": mins,
                    "requires_pickup": pickup,
                    "description": f"{name} for two-wheelers in Chennai",
                    "is_active": True,
                },
            )

        admin, created = User.objects.get_or_create(
            email="admin@bikeservice.chennai",
            defaults={
                "role": User.Role.ADMIN,
                "is_staff": True,
                "is_superuser": True,
                "is_verified": True,
                "first_name": "Platform",
                "last_name": "Admin",
                "phone": "9000000001",
            },
        )
        if created:
            admin.set_password("Admin@12345")
            admin.save()

        customer, created = User.objects.get_or_create(
            email="customer@demo.com",
            defaults={
                "role": User.Role.CUSTOMER,
                "is_verified": True,
                "first_name": "Arun",
                "last_name": "Kumar",
                "phone": "9876543210",
                "city": "Chennai",
                "latitude": 13.0827,
                "longitude": 80.2707,
            },
        )
        if created:
            customer.set_password("Customer@123")
            customer.save()

        mech_user, created = User.objects.get_or_create(
            email="mechanic@demo.com",
            defaults={
                "role": User.Role.MECHANIC,
                "is_verified": True,
                "first_name": "Suresh",
                "last_name": "M",
                "phone": "9876543211",
                "city": "Chennai",
            },
        )
        if created:
            mech_user.set_password("Mechanic@123")
            mech_user.save()

        MechanicProfile.objects.update_or_create(
            user=mech_user,
            defaults={
                "experience_years": 8,
                "bio": "Two-wheeler specialist covering T Nagar, Adyar, Velachery",
                "specialties": ["general_service", "breakdown", "engine", "brake"],
                "service_areas": ["T Nagar", "Adyar", "Velachery", "Guindy"],
                "service_radius_km": 12,
                "base_latitude": 13.0400,
                "base_longitude": 80.2330,
                "current_latitude": 13.0400,
                "current_longitude": 80.2330,
                "is_online": True,
                "approval_status": MechanicProfile.ApprovalStatus.APPROVED,
                "upi_id": "suresh@paytm",
                "upi_display_name": "Suresh M BikeCare",
                "serves_bike": True,
                "serves_car": False,
            },
        )

        car_mech_user, car_created = User.objects.get_or_create(
            email="carmech@demo.com",
            defaults={
                "role": User.Role.MECHANIC,
                "is_verified": True,
                "first_name": "Karthik",
                "last_name": "Garage",
                "phone": "9876500011",
                "city": "Chennai",
            },
        )
        if car_created:
            car_mech_user.set_password("CarMech@123")
            car_mech_user.save()

        MechanicProfile.objects.update_or_create(
            user=car_mech_user,
            defaults={
                "experience_years": 12,
                "bio": "Multi-brand car workshop — pickup, periodic service, AC",
                "specialties": ["periodic_service", "ac_service", "car_breakdown", "brake"],
                "service_areas": ["Velachery", "Adyar", "OMR", "T Nagar"],
                "service_radius_km": 15,
                "base_latitude": 13.0490,
                "base_longitude": 80.2480,
                "current_latitude": 13.0490,
                "current_longitude": 80.2480,
                "is_online": True,
                "approval_status": MechanicProfile.ApprovalStatus.APPROVED,
                "upi_id": "karthikgarage@paytm",
                "upi_display_name": "Karthik Auto Works",
                "serves_bike": False,
                "serves_car": True,
            },
        )

        Coupon.objects.update_or_create(
            code="CHENNAI10",
            defaults={
                "description": "10% off first service",
                "discount_percent": 10,
                "max_discount": 200,
                "min_order_amount": 300,
                "is_active": True,
            },
        )

        Banner.objects.get_or_create(
            title="Doorstep bike service across Chennai",
            defaults={
                "subtitle": "Book trusted mechanics in minutes",
                "is_active": True,
                "sort_order": 1,
            },
        )

        call_command("seed_parts")
        call_command("seed_shop_owner")
        call_command("seed_super_admin")
        call_command("seed_tambaram_mechanics")

        self.stdout.write(self.style.SUCCESS("Seed data ready"))
        self.stdout.write("Admin: admin@bikeservice.chennai / Admin@12345")
        self.stdout.write("Super admin: superadmin@bikeservice.chennai / SuperAdmin@12345")
        self.stdout.write("Customer: customer@demo.com / Customer@123")
        self.stdout.write("Mechanic: mechanic@demo.com / Mechanic@123")
        self.stdout.write("Tambaram bike: tambaram.bike@demo.com / Mechanic@123")
        self.stdout.write("Tambaram car: tambaram.car@demo.com / CarMech@123")
        self.stdout.write("Shop owner: shop@demo.com / Shop@123")
