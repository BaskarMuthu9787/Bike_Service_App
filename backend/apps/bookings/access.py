"""Booking access for workshop owners vs colleagues."""

from apps.mechanics.workshop_team import is_workshop_colleague, owner_profile_for_user

from .models import Booking, BookingLegAssignment

PICKUP_INBOUND_TRANSITIONS = {
    Booking.Status.ACCEPTED: {Booking.Status.ON_THE_WAY},
    Booking.Status.ON_THE_WAY: {Booking.Status.VEHICLE_PICKED_UP},
    Booking.Status.VEHICLE_PICKED_UP: {Booking.Status.ON_THE_WAY_TO_WORKSHOP},
    Booking.Status.ON_THE_WAY_TO_WORKSHOP: {Booking.Status.IN_SERVICE},
}

RETURN_OUTBOUND_TRANSITIONS = {
    Booking.Status.RETURN_FROM_WORKSHOP: {Booking.Status.RETURN_ON_THE_WAY},
    Booking.Status.RETURN_ON_THE_WAY: {Booking.Status.RETURN_DELIVERED},
    Booking.Status.RETURN_DELIVERED: set(),
}


# While the booking is in one of these, a colleague can still be on that run.
RUN_STATUSES = {
    BookingLegAssignment.Leg.PICKUP_INBOUND: frozenset(PICKUP_INBOUND_TRANSITIONS),
    BookingLegAssignment.Leg.RETURN_OUTBOUND: frozenset(
        {
            Booking.Status.PAID,
            Booking.Status.RETURN_FROM_WORKSHOP,
            Booking.Status.RETURN_ON_THE_WAY,
        }
    ),
    BookingLegAssignment.Leg.PARTS_COLLECT: frozenset(
        {Booking.Status.IN_SERVICE, Booking.Status.AWAITING_REPAIR_APPROVAL}
    ),
}


def run_is_over(assignment: BookingLegAssignment, booking: Booking) -> bool:
    return booking.status not in RUN_STATUSES[assignment.leg]


def is_booking_owner(user, booking: Booking) -> bool:
    if not booking.mechanic_id:
        return False
    return booking.mechanic.user_id == user.id


def pending_leg_assignment(user, booking: Booking):
    return (
        BookingLegAssignment.active.filter(
            booking=booking,
            assigned_user=user,
            status=BookingLegAssignment.Status.PENDING,
        )
        .select_related("booking")
        .first()
    )


def active_leg_assignment(user, booking: Booking):
    return (
        BookingLegAssignment.active.filter(
            booking=booking,
            assigned_user=user,
            status=BookingLegAssignment.Status.ACTIVE,
        )
        .select_related("booking")
        .first()
    )


def colleague_leg_assignment(user, booking: Booking):
    """Pending or active assignment for this colleague on the booking."""
    return (
        BookingLegAssignment.active.filter(
            booking=booking,
            assigned_user=user,
            status__in=(
                BookingLegAssignment.Status.PENDING,
                BookingLegAssignment.Status.ACTIVE,
            ),
        )
        .select_related("booking")
        .first()
    )


def can_view_booking(user, booking: Booking) -> bool:
    if user.role == "customer" and booking.customer_id == user.id:
        return True
    if user.role in ("admin", "super_admin") or user.is_staff:
        return True
    if is_booking_owner(user, booking):
        return True
    if active_leg_assignment(user, booking):
        return True
    return False


def colleague_may_transition(assignment: BookingLegAssignment, from_status: str, to_status: str) -> bool:
    if assignment.leg == BookingLegAssignment.Leg.PICKUP_INBOUND:
        allowed = PICKUP_INBOUND_TRANSITIONS.get(from_status, set())
        return to_status in allowed
    if assignment.leg == BookingLegAssignment.Leg.RETURN_OUTBOUND:
        allowed = RETURN_OUTBOUND_TRANSITIONS.get(from_status, set())
        return to_status in allowed
    return False


def _owner_blocked_by_active_colleague(booking: Booking, new_status: str) -> bool:
    """While a colleague leg is active, owner must not advance that leg's field steps."""
    pickup_statuses = {
        Booking.Status.ON_THE_WAY,
        Booking.Status.VEHICLE_PICKED_UP,
        Booking.Status.ON_THE_WAY_TO_WORKSHOP,
        Booking.Status.IN_SERVICE,
    }
    return_statuses = {
        Booking.Status.RETURN_ON_THE_WAY,
        Booking.Status.RETURN_DELIVERED,
    }
    if new_status not in pickup_statuses and new_status not in return_statuses:
        return False
    if new_status in pickup_statuses:
        active = BookingLegAssignment.active.filter(
            booking=booking,
            leg=BookingLegAssignment.Leg.PICKUP_INBOUND,
            status=BookingLegAssignment.Status.ACTIVE,
        ).exists()
        return active
    if new_status in return_statuses:
        return BookingLegAssignment.active.filter(
            booking=booking,
            leg=BookingLegAssignment.Leg.RETURN_OUTBOUND,
            status=BookingLegAssignment.Status.ACTIVE,
        ).exists()
    return False


def can_update_status(user, booking: Booking, new_status: str) -> bool:
    if is_booking_owner(user, booking):
        if _owner_blocked_by_active_colleague(booking, new_status):
            return False
        return True
    assignment = active_leg_assignment(user, booking)
    if not assignment:
        return False
    return colleague_may_transition(assignment, booking.status, new_status)


def can_share_trip(user, booking: Booking) -> bool:
    if is_booking_owner(user, booking):
        return booking.status in (Booking.Status.ON_THE_WAY, Booking.Status.RETURN_ON_THE_WAY)
    assignment = active_leg_assignment(user, booking)
    if not assignment:
        return False
    if assignment.leg == BookingLegAssignment.Leg.PICKUP_INBOUND:
        return booking.status == Booking.Status.ON_THE_WAY
    if assignment.leg == BookingLegAssignment.Leg.RETURN_OUTBOUND:
        return booking.status == Booking.Status.RETURN_ON_THE_WAY
    return False


def can_start_return_trip(user, booking: Booking) -> bool:
    return is_booking_owner(user, booking)


def can_accept_booking(user) -> bool:
    if not user.is_authenticated or user.role != "mechanic":
        return False
    if is_workshop_colleague(user):
        return False
    return owner_profile_for_user(user) is not None


def can_submit_estimate(user, booking: Booking) -> bool:
    return is_booking_owner(user, booking)