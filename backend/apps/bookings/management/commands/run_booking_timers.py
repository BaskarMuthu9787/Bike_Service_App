import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from apps.bookings.tasks import run_due_booking_timers


class Command(BaseCommand):
    help = (
        "Time out unanswered requests, open disputes for unconfirmed UPI payments "
        "and escalate refunds nobody sent"
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--every",
            type=int,
            metavar="SECONDS",
            help="Keep running and repeat (local development without Celery beat)",
        )

    def handle(self, *args, **options):
        every = options["every"]
        if not every:
            self._run()
            return
        self.stdout.write(f"Booking timers run every {every} seconds. Press Ctrl+C to stop.")
        while True:
            try:
                self._run(quiet=True)
            except Exception as exc:  # one bad pass must not stop the timers
                self.stderr.write(f"Booking timers failed, trying again: {exc}")
            close_old_connections()
            time.sleep(max(every, 1))

    def _run(self, quiet=False):
        result = run_due_booking_timers()
        if quiet and not any(result.values()):
            return
        self.stdout.write(
            self.style.SUCCESS(
                f"Timed out {result['timed_out']} request(s), "
                f"opened {result['disputes_opened']} dispute(s), "
                f"escalated {result['refunds_escalated']} refund(s)"
            )
        )
