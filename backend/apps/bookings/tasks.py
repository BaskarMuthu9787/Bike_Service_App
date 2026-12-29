from celery import shared_task


def run_due_booking_timers() -> dict:
    """Everything that must happen because time passed, not because someone clicked."""
    from apps.payments.disputes import open_overdue_disputes

    from .services import BookingService

    return {
        "timed_out": BookingService.expire_stale_requests(),
        "disputes_opened": open_overdue_disputes(),
    }


@shared_task
def run_booking_timers():
    return run_due_booking_timers()
