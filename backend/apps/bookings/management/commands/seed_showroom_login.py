"""A practice showroom with its own login, clearly marked TEST. Not a real business."""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.bookings.models import CarShowroom, CarShowroomStaff

User = get_user_model()


class Command(BaseCommand):
    help = "Demo showroom login: showroom@demo.com"

    def handle(self, *args, **options):
        place, _ = CarShowroom.objects.update_or_create(
            ref="demo-skoda",
            defaults={
                "name": "TEST Skoda Showroom",
                "brand": "Skoda",
                "latitude": "13.030000",
                "longitude": "80.235000",
                "address": "Practice showroom, T Nagar, Chennai",
                "hours": "Mon-Sat, 9 am to 6 pm",
                "phone": "9000000111",
            },
        )
        user, created = User.objects.get_or_create(
            email="showroom@demo.com",
            defaults={"first_name": "Divya", "last_name": "Showroom", "is_verified": True, "phone": "9000000111"},
        )
        user.role = User.Role.CAR_SHOWROOM
        if created:
            user.set_password("Showroom@123")
        user.save()
        CarShowroomStaff.objects.update_or_create(
            user=user, defaults={"showroom": place, "approval_status": "approved"}
        )
        self.stdout.write(self.style.SUCCESS("Showroom: showroom@demo.com / Showroom@123"))
