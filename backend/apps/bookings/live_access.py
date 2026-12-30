"""Who may follow a booking live. Same rules as the REST endpoints."""

from .access import colleague_leg_assignment, is_booking_owner
from .models import Booking


def is_admin(user) -> bool:
    return user.role == "admin" or user.is_staff


def is_party(user, booking: Booking) -> bool:
    """The customer, the workshop owner or an admin."""
    return bool(
        is_admin(user)
        or booking.customer_id == user.id
        or is_booking_owner(user, booking)
    )


def live_access(user, booking_id: int) -> tuple[bool, bool]:
    """(may watch, may send the vehicle's position) for one booking."""
    if not user.is_authenticated:
        return False, False
    booking = Booking.active.select_related("mechanic").filter(pk=booking_id).first()
    if not booking:
        return False, False
    drives = is_booking_owner(user, booking) or colleague_leg_assignment(user, booking) is not None
    return is_party(user, booking) or drives, drives


def can_follow_mechanic(user, mechanic_id: int) -> bool:
    """The mechanic, an admin, or a customer with a running job at that workshop."""
    if not user.is_authenticated:
        return False
    if is_admin(user):
        return True
    profile = getattr(user, "mechanic_profile", None)
    if profile and profile.id == mechanic_id:
        return True
    return (
        Booking.active.filter(customer=user, mechanic_id=mechanic_id)
        .exclude(
            status__in=(
                Booking.Status.REQUESTED,
                Booking.Status.REJECTED,
                Booking.Status.TIMED_OUT,
                Booking.Status.CANCELLED,
                Booking.Status.CLOSED,
            )
        )
        .exists()
    )
