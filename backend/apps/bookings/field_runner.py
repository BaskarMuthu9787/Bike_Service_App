"""Workshop colleague running pickup/return legs — customer-facing summary."""

from __future__ import annotations

from apps.mechanics.models import MechanicWorkshopMember

from .models import Booking, BookingLegAssignment

PICKUP_CUSTOMER_STATUSES = frozenset(
    {
        Booking.Status.ACCEPTED,
        Booking.Status.ON_THE_WAY,
        Booking.Status.VEHICLE_PICKED_UP,
        Booking.Status.ON_THE_WAY_TO_WORKSHOP,
    }
)

RETURN_CUSTOMER_STATUSES = frozenset(
    {
        Booking.Status.PAID,
        Booking.Status.RETURN_FROM_WORKSHOP,
        Booking.Status.RETURN_ON_THE_WAY,
        Booking.Status.RETURN_DELIVERED,
    }
)


def _runner_display_name(assignment: BookingLegAssignment, owner_profile_id: int) -> str:
    member = (
        MechanicWorkshopMember.active.filter(
            member_user=assignment.assigned_user_id,
            owner_profile_id=owner_profile_id,
        )
        .first()
    )
    if member and member.display_name:
        return member.display_name
    u = assignment.assigned_user
    name = f"{u.first_name} {u.last_name}".strip()
    return name or u.email or u.phone or "Workshop runner"


def _runner_phone(assignment: BookingLegAssignment, owner_profile_id: int) -> str:
    member = (
        MechanicWorkshopMember.active.filter(
            member_user=assignment.assigned_user_id,
            owner_profile_id=owner_profile_id,
        )
        .first()
    )
    if member and member.phone:
        return member.phone
    return assignment.assigned_user.phone or ""


def active_leg_for_customer(booking: Booking) -> str | None:
    if booking.service_mode != Booking.ServiceMode.PICKUP or not booking.mechanic_id:
        return None
    if booking.status in PICKUP_CUSTOMER_STATUSES:
        return BookingLegAssignment.Leg.PICKUP_INBOUND
    if booking.status in RETURN_CUSTOMER_STATUSES:
        return BookingLegAssignment.Leg.RETURN_OUTBOUND
    return None


def active_field_assignment(booking: Booking) -> BookingLegAssignment | None:
    leg = active_leg_for_customer(booking)
    if not leg:
        return None
    return (
        BookingLegAssignment.active.filter(
            booking=booking,
            leg=leg,
            status=BookingLegAssignment.Status.ACTIVE,
        )
        .select_related("assigned_user", "booking__mechanic__user")
        .first()
    )


def is_colleague_runner(booking: Booking, assignment: BookingLegAssignment) -> bool:
    """True when the runner is not the workshop owner (assigned colleague)."""
    if not booking.mechanic_id:
        return False
    return assignment.assigned_user_id != booking.mechanic.user_id


def field_runner_payload_for_customer(booking: Booking) -> dict | None:
    assignment = active_field_assignment(booking)
    if not assignment or not is_colleague_runner(booking, assignment):
        return None
    workshop = ""
    if booking.mechanic_id and booking.mechanic and booking.mechanic.user:
        workshop = booking.mechanic.user.full_name or booking.mechanic.user.email or ""
    leg_label = (
        "pickup"
        if assignment.leg == BookingLegAssignment.Leg.PICKUP_INBOUND
        else "return"
    )
    return {
        "name": _runner_display_name(assignment, booking.mechanic_id),
        "phone": _runner_phone(assignment, booking.mechanic_id),
        "leg": leg_label,
        "workshop_name": workshop,
        "is_on_trip": booking.status
        in (
            Booking.Status.ON_THE_WAY,
            Booking.Status.ON_THE_WAY_TO_WORKSHOP,
            Booking.Status.RETURN_ON_THE_WAY,
        ),
    }


def notify_customer_field_runner(booking: Booking, *, event: str, extra: str = "") -> None:
    """In-app alert for customer about colleague pickup/return (no-op if no colleague runner)."""
    from apps.notifications.services import notify_user

    payload = field_runner_payload_for_customer(booking)
    if not payload and event != "leg_assigned":
        assignment = active_field_assignment(booking)
        if assignment and is_colleague_runner(booking, assignment):
            payload = {
                "name": _runner_display_name(assignment, booking.mechanic_id),
                "phone": _runner_phone(assignment, booking.mechanic_id),
                "leg": (
                    "pickup"
                    if assignment.leg == BookingLegAssignment.Leg.PICKUP_INBOUND
                    else "return"
                ),
                "workshop_name": booking.mechanic.user.full_name if booking.mechanic else "",
                "is_on_trip": False,
            }
    if not payload:
        return

    name = payload["name"]
    workshop = payload["workshop_name"] or "your workshop"
    leg = payload["leg"]
    vehicle = booking.vertical  # "bike" or "car"
    data = {"booking_id": booking.id, "kind": event, "leg": leg}

    if event == "leg_assigned":
        if leg == "pickup":
            title = "Pickup person assigned"
            body = (
                f"{name} from {workshop} will collect your {vehicle}. "
                f"When they are on the way and share the route, you can track them live on this booking."
            )
        else:
            title = "Return delivery assigned"
            body = (
                f"{name} from {workshop} will deliver your {vehicle} back. "
                f"Live map tracking appears here when they start the return trip and share their route."
            )
    elif event == "on_the_way":
        title = f"{name} is on the way"
        body = (
            f"Your {leg} runner is heading to you. "
            f"When they share the trip link, tap Track on Google Maps on booking {booking.booking_number}."
        )
    elif event == "to_workshop":
        title = f"{vehicle.capitalize()} picked up"
        body = (
            f"{name} has your {vehicle} and is on the way to {workshop}. "
            f"You will see In service when it arrives at the workshop."
        )
    elif event == "return_from_workshop":
        title = "Return delivery started"
        body = (
            f"{name} from {workshop} is collecting your serviced {vehicle} from the workshop. "
            f"You will be notified when they are on the way to you."
        )
    elif event == "return_delivered":
        title = f"{vehicle.capitalize()} handed over"
        body = (
            f"Your {vehicle} was handed over by {name}. "
            f"The booking will close after the workshop confirms."
        )
    elif event == "trip_share":
        title = "Live tracking ready"
        body = (
            f"{name} shared their live route ({leg}). "
            f"Open booking {booking.booking_number} and tap Track on Google Maps."
        )
    else:
        title = "Booking update"
        body = extra or f"Update from {name} ({workshop})."

    notify_user(booking.customer, title=title, body=body, data=data)