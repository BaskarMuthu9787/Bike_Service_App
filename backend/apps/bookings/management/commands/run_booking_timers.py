from django.core.management.base import BaseCommand

from apps.bookings.tasks import run_due_booking_timers


class Command(BaseCommand):
    help = "Time out unanswered requests and open disputes for unconfirmed UPI payments"

    def handle(self, *args, **options):
        result = run_due_booking_timers()
        self.stdout.write(
            self.style.SUCCESS(
                f"Timed out {result['timed_out']} request(s), "
                f"opened {result['disputes_opened']} dispute(s)"
            )
        )
