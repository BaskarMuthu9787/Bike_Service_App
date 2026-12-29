import pytest

from apps.bookings.models import Booking, BookingLegAssignment
from apps.mechanics.models import MechanicWorkshopMember
from conftest import (
    accept_pickup_booking,
    auth_client,
    create_pickup_booking,
    pay_pickup_job,
    set_status,
)


def _member_id(colleague_user):
    return MechanicWorkshopMember.objects.get(member_user=colleague_user).id


@pytest.mark.django_db
def test_colleague_can_decline_leg(
    api_client, customer, bike, mechanic, mechanic_user, colleague_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    owner = auth_client(mechanic_user)
    assigned = owner.post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": _member_id(colleague_user)},
        format="json",
    )
    assert assigned.status_code == 200, assigned.data
    declined = auth_client(colleague_user).post(
        f"/api/v1/bookings/{booking.id}/respond-leg/",
        {"action": "decline"},
        format="json",
    )
    assert declined.status_code == 200, declined.data
    assignment = BookingLegAssignment.objects.get(booking=booking, assigned_user=colleague_user)
    assert assignment.status == BookingLegAssignment.Status.CANCELLED


@pytest.mark.django_db
def test_owner_confirms_colleague_payout_after_handoff(
    api_client, customer, bike, mechanic, mechanic_user, colleague_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    owner = auth_client(mechanic_user)
    owner.post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": _member_id(colleague_user)},
        format="json",
    )
    colleague = auth_client(colleague_user)
    colleague.post(
        f"/api/v1/bookings/{booking.id}/respond-leg/",
        {"action": "accept"},
        format="json",
    )
    for status in (
        "on_the_way",
        "vehicle_picked_up",
        "on_the_way_to_workshop",
        "in_service",
    ):
        res = set_status(colleague, booking.id, status)
        assert res.status_code == 200, res.data

    assignment = BookingLegAssignment.objects.get(booking=booking, assigned_user=colleague_user)
    assert assignment.status == BookingLegAssignment.Status.COMPLETED
    paid = owner.post(
        f"/api/v1/bookings/{booking.id}/confirm-leg-payout/",
        {"assignment_id": assignment.id},
        format="json",
    )
    assert paid.status_code == 200, paid.data
    assignment.refresh_from_db()
    assert assignment.payout_paid_at is not None


@pytest.mark.django_db
def test_owner_assigns_return_runner_after_payment(
    api_client, customer, bike, mechanic, mechanic_user, colleague_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    booking = pay_pickup_job(booking, customer, mechanic_user, drop_mode="return_to_pickup")
    owner = auth_client(mechanic_user)
    started = owner.post(f"/api/v1/bookings/{booking.id}/start-return-trip/", {}, format="json")
    assert started.status_code == 200, started.data
    assigned = owner.post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "return_outbound", "member_id": _member_id(colleague_user)},
        format="json",
    )
    assert assigned.status_code == 200, assigned.data
    assignment = BookingLegAssignment.objects.get(
        booking=booking,
        assigned_user=colleague_user,
        leg=BookingLegAssignment.Leg.RETURN_OUTBOUND,
    )
    assert assignment.status == BookingLegAssignment.Status.PENDING
    booking.refresh_from_db()
    assert booking.status == Booking.Status.RETURN_FROM_WORKSHOP


@pytest.mark.django_db
def test_owner_can_update_colleague_availability(mechanic_user, colleague_user):
    owner = auth_client(mechanic_user)
    member_id = _member_id(colleague_user)
    patched = owner.patch(
        f"/api/v1/mechanics/team/members/{member_id}/",
        {"available_for_runs": False, "display_name": "Night runner"},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    assert patched.data["available_for_runs"] is False
    assert patched.data["display_name"] == "Night runner"
