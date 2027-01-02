"""Assign pickup/return legs to workshop colleagues."""

from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.mechanics.models import MechanicWorkshopMember
from apps.mechanics.workshop_team import owner_profile_for_user
from apps.notifications.services import notify_user

from .field_runner import notify_customer_field_runner
from .models import Booking, BookingLegAssignment


@transaction.atomic
def assign_booking_leg(booking: Booking, owner_user, *, leg: str, member_id: int) -> BookingLegAssignment:
    if booking.service_mode != Booking.ServiceMode.PICKUP:
        raise ValueError("Leg assignment is only for pickup service mode")
    owner = owner_profile_for_user(owner_user)
    if not owner or booking.mechanic_id != owner.id:
        raise ValueError("Not your booking")
    try:
        member = MechanicWorkshopMember.active.get(pk=member_id, owner_profile=owner, is_active=True)
    except MechanicWorkshopMember.DoesNotExist as exc:
        raise ValueError("Colleague not found in your team") from exc
    if not member.available_for_runs:
        raise ValueError("Colleague is marked unavailable for runs today — assign someone else or use I'll run myself")

    if leg == BookingLegAssignment.Leg.PICKUP_INBOUND:
        if booking.status not in (
            Booking.Status.ACCEPTED,
            Booking.Status.ON_THE_WAY,
            Booking.Status.VEHICLE_PICKED_UP,
            Booking.Status.ON_THE_WAY_TO_WORKSHOP,
        ):
            raise ValueError("Pickup leg can only be assigned before workshop service starts")
    elif leg == BookingLegAssignment.Leg.RETURN_OUTBOUND:
        if booking.drop_mode in ("", Booking.DropMode.WORKSHOP_PICKUP):
            raise ValueError("No doorstep return — customer collects from workshop")
        if booking.status not in (
            Booking.Status.PAID,
            Booking.Status.RETURN_FROM_WORKSHOP,
            Booking.Status.RETURN_ON_THE_WAY,
        ):
            raise ValueError("Assign return runner after payment, before handover")
    else:
        raise ValueError("Invalid leg")

    BookingLegAssignment.active.filter(
        booking=booking,
        leg=leg,
        status__in=(BookingLegAssignment.Status.PENDING, BookingLegAssignment.Status.ACTIVE),
    ).update(status=BookingLegAssignment.Status.CANCELLED)

    assignment = BookingLegAssignment.objects.create(
        booking=booking,
        leg=leg,
        assigned_user=member.member_user,
        assigned_by=owner_user,
        status=BookingLegAssignment.Status.PENDING,
    )
    leg_label = "pickup from customer" if leg == BookingLegAssignment.Leg.PICKUP_INBOUND else "return delivery"
    notify_user(
        member.member_user,
        title=f"Leg request: {leg_label}",
        body=(
            f"Booking {booking.booking_number} — you earn at least "
            f"₹{expected_payout(assignment)}. Accept the task to start your run."
        ),
        data={"booking_id": booking.id, "leg": leg, "assignment_id": assignment.id},
    )
    notify_customer_field_runner(booking, event="leg_assigned")
    return assignment


def _runner_payout_for_leg(assignment: BookingLegAssignment) -> Decimal:
    """Half of the trip's fee, but never less than the minimum for one run."""
    booking = assignment.booking
    if assignment.leg == BookingLegAssignment.Leg.PICKUP_INBOUND:
        base = Decimal(booking.pickup_fee or 0)
    elif assignment.leg == BookingLegAssignment.Leg.PARTS_COLLECT:
        base = sum((p.collect_fee for p in assignment.car_parts.all()), Decimal("0"))
    else:
        base = Decimal(booking.drop_fee or 0)
    minimum = Decimal(str(settings.COLLEAGUE_MIN_PAYOUT))
    return max(base * Decimal("0.5"), minimum).quantize(Decimal("0.01"))


def expected_payout(assignment: BookingLegAssignment) -> Decimal:
    """What this run pays: the recorded amount once finished, the current rate before that."""
    if assignment.payout_amount > 0:
        return assignment.payout_amount
    return _runner_payout_for_leg(assignment)


def active_colleague_leg(booking: Booking, leg: str):
    return BookingLegAssignment.active.filter(
        booking=booking,
        leg=leg,
        status=BookingLegAssignment.Status.ACTIVE,
    ).first()


@transaction.atomic
def owner_self_run_leg(booking: Booking, owner_user, *, leg: str) -> None:
    """Owner runs pickup/return — cancel pending/active colleague leg requests for that leg."""
    from .access import is_booking_owner

    if not is_booking_owner(owner_user, booking):
        raise ValueError("Not your booking")
    if leg not in (
        BookingLegAssignment.Leg.PICKUP_INBOUND,
        BookingLegAssignment.Leg.RETURN_OUTBOUND,
    ):
        raise ValueError("Invalid leg")
    to_cancel = list(
        BookingLegAssignment.active.filter(
            booking=booking,
            leg=leg,
            status__in=(
                BookingLegAssignment.Status.PENDING,
                BookingLegAssignment.Status.ACTIVE,
            ),
        ).select_related("assigned_user")
    )
    for assignment in to_cancel:
        assignment.status = BookingLegAssignment.Status.CANCELLED
        assignment.save(update_fields=["status", "updated_at"])
        notify_user(
            assignment.assigned_user,
            title="Leg assignment cancelled",
            body=f"Owner will run {assignment.get_leg_display()} for {booking.booking_number}.",
            data={"booking_id": booking.id, "leg": leg},
        )


@transaction.atomic
def respond_to_leg_assignment(booking: Booking, colleague_user, *, action: str) -> BookingLegAssignment:
    assignment = (
        BookingLegAssignment.active.filter(
            booking=booking,
            assigned_user=colleague_user,
            status=BookingLegAssignment.Status.PENDING,
        )
        .first()
    )
    if not assignment:
        raise ValueError("No pending leg request for you on this booking")
    if action == "decline":
        assignment.status = BookingLegAssignment.Status.CANCELLED
        assignment.save(update_fields=["status", "updated_at"])
        if assignment.assigned_by_id:
            from django.contrib.auth import get_user_model

            owner = get_user_model().objects.filter(pk=assignment.assigned_by_id).first()
            if owner:
                notify_user(
                    owner,
                    title="Colleague declined leg",
                    body=f"{assignment.get_leg_display()} for {booking.booking_number} — assign another runner.",
                    data={"booking_id": booking.id, "leg": assignment.leg},
                )
        return assignment
    if action != "accept":
        raise ValueError("Invalid action")
    assignment.status = BookingLegAssignment.Status.ACTIVE
    assignment.save(update_fields=["status", "updated_at"])
    if assignment.assigned_by_id:
        from django.contrib.auth import get_user_model

        owner = get_user_model().objects.filter(pk=assignment.assigned_by_id).first()
        if owner:
            notify_user(
                owner,
                title="Colleague accepted leg",
                body=f"{assignment.get_leg_display()} for {booking.booking_number} is in progress.",
                data={"booking_id": booking.id, "leg": assignment.leg},
            )
    return assignment


def colleague_leg_summary(user) -> dict:
    qs = BookingLegAssignment.objects.filter(assigned_user=user)
    completed = qs.filter(status=BookingLegAssignment.Status.COMPLETED)
    paid = completed.filter(payout_paid_at__isnull=False)
    unpaid = completed.filter(payout_paid_at__isnull=True)
    paid_total = paid.aggregate(s=Sum("payout_amount"))["s"] or Decimal("0")
    pending_total = unpaid.aggregate(s=Sum("payout_amount"))["s"] or Decimal("0")
    return {
        "pending_requests": qs.filter(status=BookingLegAssignment.Status.PENDING).count(),
        "active_legs": qs.filter(status=BookingLegAssignment.Status.ACTIVE).count(),
        "completed_legs": completed.count(),
        "total_earnings": str(paid_total.quantize(Decimal("0.01"))),
        "pending_payout": str(pending_total.quantize(Decimal("0.01"))),
    }


def close_finished_legs(booking: Booking) -> None:
    """A run nobody finished ends with its stage, so the colleague loses access to the customer."""
    from .access import run_is_over

    open_legs = BookingLegAssignment.active.filter(
        booking=booking,
        status__in=(BookingLegAssignment.Status.PENDING, BookingLegAssignment.Status.ACTIVE),
    ).select_related("assigned_user")
    for assignment in open_legs:
        if not run_is_over(assignment, booking):
            continue
        assignment.status = BookingLegAssignment.Status.CANCELLED
        assignment.save(update_fields=["status", "updated_at"])
        notify_user(
            assignment.assigned_user,
            title="Run no longer needed",
            body=f"{booking.booking_number}: {assignment.get_leg_display()} is already done.",
            data={"booking_id": booking.id, "leg": assignment.leg, "screen": "runs"},
        )


def maybe_complete_leg_assignment(booking: Booking, new_status: str, user) -> None:
    """Mark colleague leg complete when they reach handoff statuses."""
    assignment = BookingLegAssignment.active.filter(
        booking=booking,
        assigned_user=user,
        status=BookingLegAssignment.Status.ACTIVE,
    ).first()
    if not assignment:
        return
    done = False
    if assignment.leg == BookingLegAssignment.Leg.PICKUP_INBOUND and new_status == Booking.Status.IN_SERVICE:
        done = True
    if assignment.leg == BookingLegAssignment.Leg.RETURN_OUTBOUND and new_status == Booking.Status.RETURN_DELIVERED:
        done = True
    if done:
        complete_leg(assignment)


def complete_leg(assignment: BookingLegAssignment) -> None:
    """The run is done: fix what the colleague earns and tell both."""
    booking = assignment.booking
    assignment.status = BookingLegAssignment.Status.COMPLETED
    assignment.completed_at = timezone.now()
    assignment.payout_amount = _runner_payout_for_leg(assignment)
    assignment.save(update_fields=["status", "completed_at", "payout_amount", "updated_at"])
    if assignment.assigned_by_id:
        from django.contrib.auth import get_user_model

        owner = get_user_model().objects.filter(pk=assignment.assigned_by_id).first()
        if owner:
            amt = assignment.payout_amount
            notify_user(
                owner,
                title="Pay colleague for completed run",
                body=(
                    f"{assignment.get_leg_display()} done for {booking.booking_number}. "
                    f"Pay colleague ₹{amt} on the booking."
                ),
                data={"booking_id": booking.id, "leg": assignment.leg},
            )
            notify_user(
                assignment.assigned_user,
                title="Run completed",
                body=(
                    f"{assignment.get_leg_display()} finished for {booking.booking_number}. "
                    f"Owner owes ₹{amt} — they will confirm payment in the app."
                ),
                data={"booking_id": booking.id, "leg": assignment.leg, "screen": "runs"},
            )


@transaction.atomic
def confirm_leg_payout(booking: Booking, owner_user, *, assignment_id: int) -> BookingLegAssignment:
    from .access import is_booking_owner

    if not is_booking_owner(owner_user, booking):
        raise ValueError("Not your booking")
    try:
        assignment = BookingLegAssignment.active.get(pk=assignment_id, booking=booking)
    except BookingLegAssignment.DoesNotExist as exc:
        raise ValueError("Leg assignment not found") from exc
    if assignment.status != BookingLegAssignment.Status.COMPLETED:
        raise ValueError("Pay only after the colleague finishes the run")
    if assignment.payout_paid_at:
        raise ValueError("Already marked paid")
    if assignment.payout_amount <= 0:
        assignment.payout_amount = _runner_payout_for_leg(assignment)
    assignment.payout_paid_at = timezone.now()
    assignment.payout_paid_by = owner_user
    assignment.save(
        update_fields=["payout_amount", "payout_paid_at", "payout_paid_by", "updated_at"]
    )
    notify_user(
        assignment.assigned_user,
        title="Run payment received",
        body=f"₹{assignment.payout_amount} for {assignment.get_leg_display()} — {booking.booking_number}.",
        data={
            "booking_id": booking.id,
            "leg": assignment.leg,
            "assignment_id": assignment.id,
            "screen": "runs",
        },
    )
    return assignment