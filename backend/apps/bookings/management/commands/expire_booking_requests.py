from django.core.management.base import BaseCommand

from apps.bookings.services import BookingService


class Command(BaseCommand):
    help = "Mark requested bookings as timed out when no mechanic accepted in time"

    def handle(self, *args, **options):
        expired = BookingService.expire_stale_requests()
        self.stdout.write(self.style.SUCCESS(f"Timed out {expired} booking request(s)"))
