import pytest

from apps.bookings.models import Booking, BookingLegAssignment
from apps.mechanics.models import MechanicWorkshopMember
from apps.notifications.models import Notification
from conftest import (
    accept_pickup_booking,
    auth_client,
    create_pickup_booking,
    set_status,
)


def _member_id(colleague_user):
    return MechanicWorkshopMember.objects.get(member_user=colleague_user).id


@pytest.mark.django_db
def test_owner_lists_and_adds_team_member(mechanic_user):
    client = auth_client(mechanic_user)
    listed = client.get("/api/v1/mechanics/team/members/")
    assert listed.status_code == 200, listed.data

    created = client.post(
        "/api/v1/mechanics/team/members/",
        {
            "display_name": "New Runner",
            "phone": "9000000199",
            "email": "phase2.runner@test.com",
            "password": "Test@12345",
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["display_name"] == "New Runner"

    listed_after = client.get("/api/v1/mechanics/team/members/")
    assert listed_after.status_code == 200
    names = [row["display_name"] for row in listed_after.data]
    assert "New Runner" in names


@pytest.mark.django_db
def test_colleague_cannot_manage_team(colleague_user):
    client = auth_client(colleague_user)
    listed = client.get("/api/v1/mechanics/team/members/")
    created = client.post(
        "/api/v1/mechanics/team/members/",
        {"display_name": "X", "phone": "9000000188"},
        format="json",
    )
    assert listed.status_code == 403
    assert created.status_code == 403


@pytest.mark.django_db
def test_workshop_context_roles(mechanic_user, colleague_user):
    owner = auth_client(mechanic_user).get("/api/v1/mechanics/workshop/context/")
    colleague = auth_client(colleague_user).get("/api/v1/mechanics/workshop/context/")
    assert owner.status_code == 200
    assert colleague.status_code == 200
    assert owner.data["workshop_role"] == "owner"
    assert colleague.data["workshop_role"] == "colleague"


@pytest.mark.django_db
def test_colleague_toggles_run_availability(colleague_user):
    client = auth_client(colleague_user)
    res = client.patch(
        "/api/v1/mechanics/workshop/my-availability/",
        {"available_for_runs": False},
        format="json",
    )
    assert res.status_code == 200, res.data
    assert res.data["available_for_runs"] is False


@pytest.mark.django_db
def test_owner_assigns_pickup_leg_and_colleague_accepts(
    api_client, customer, bike, mechanic, mechanic_user, colleague_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    member_id = _member_id(colleague_user)

    owner = auth_client(mechanic_user)
    assigned = owner.post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": member_id},
        format="json",
    )
    assert assigned.status_code == 200, assigned.data
    assignment = BookingLegAssignment.objects.get(booking=booking, assigned_user=colleague_user)
    assert assignment.status == BookingLegAssignment.Status.PENDING
    assert Notification.objects.filter(user=colleague_user, title__icontains="Leg request").exists()

    colleague = auth_client(colleague_user)
    legs = colleague.get("/api/v1/mechanics/workshop/my-legs/")
    assert legs.status_code == 200
    assert any(row["booking_id"] == booking.id for row in legs.data)

    accepted = colleague.post(
        f"/api/v1/bookings/{booking.id}/respond-leg/",
        {"action": "accept"},
        format="json",
    )
    assert accepted.status_code == 200, accepted.data
    assignment.refresh_from_db()
    assert assignment.status == BookingLegAssignment.Status.ACTIVE

    blocked = set_status(owner, booking.id, "on_the_way")
    assert blocked.status_code == 403

    step = set_status(colleague, booking.id, "on_the_way")
    assert step.status_code == 200, step.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.ON_THE_WAY


@pytest.mark.django_db
def test_workshop_visit_cannot_assign_leg(booking, mechanic_user, colleague_user):
    owner = auth_client(mechanic_user)
    accept = owner.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200
    assigned = owner.post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": _member_id(colleague_user)},
        format="json",
    )
    assert assigned.status_code == 400


@pytest.mark.django_db
def test_owner_self_run_cancels_colleague_leg(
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
    self_run = owner.post(
        f"/api/v1/bookings/{booking.id}/self-run-leg/",
        {"leg": "pickup_inbound"},
        format="json",
    )
    assert self_run.status_code == 200, self_run.data
    assignment = BookingLegAssignment.objects.get(booking=booking, assigned_user=colleague_user)
    assert assignment.status == BookingLegAssignment.Status.CANCELLED
