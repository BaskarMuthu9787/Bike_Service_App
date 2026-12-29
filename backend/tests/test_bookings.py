import pytest

from apps.bookings.models import Booking
from conftest import (
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
    booking_payload,
    set_status,
)


@pytest.mark.django_db
def test_customer_creates_bike_booking(api_client, customer, bike, mechanic):
    api_client.force_authenticate(customer)
    res = api_client.post(
        "/api/v1/bookings/",
        booking_payload(bike, preferred_mechanic=mechanic.id),
        format="json",
    )
    assert res.status_code == 201
    assert res.data["status"] == "requested"
    assert res.data["bike"] == bike.id
    assert res.data["service_mode"] == "workshop_visit"


@pytest.mark.django_db
def test_mechanic_accepts_booking(booking, mechanic_user):
    client = auth_client(mechanic_user)
    res = client.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert res.status_code == 200
    assert res.data["status"] == "accepted"
    booking.refresh_from_db()
    assert booking.mechanic_id == mechanic_user.mechanic_profile.id


@pytest.mark.django_db
def test_colleague_cannot_accept_booking(booking, colleague_user):
    client = auth_client(colleague_user)
    res = client.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert res.status_code == 403
    booking.refresh_from_db()
    assert booking.status == Booking.Status.REQUESTED


@pytest.mark.django_db
def test_invalid_status_jump_rejected(booking, mechanic_user):
    client = auth_client(mechanic_user)
    accept = client.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200
    jumped = set_status(client, booking.id, "in_service")
    assert jumped.status_code == 400
    booking.refresh_from_db()
    assert booking.status == Booking.Status.ACCEPTED


@pytest.mark.django_db
def test_pickup_happy_path_to_in_service(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    api_client.force_authenticate(customer)
    created = api_client.post(
        "/api/v1/bookings/",
        booking_payload(bike, service_mode="pickup", preferred_mechanic=mechanic.id),
        format="json",
    )
    assert created.status_code == 201, created.data
    booking_id = created.data["id"]

    mech = auth_client(mechanic_user)
    accept = mech.post(f"/api/v1/bookings/{booking_id}/accept/", {}, format="json")
    assert accept.status_code == 200, accept.data
    for status in (
        "on_the_way",
        "vehicle_picked_up",
        "on_the_way_to_workshop",
        "in_service",
    ):
        res = set_status(mech, booking_id, status)
        assert res.status_code == 200, res.data
        assert res.data["status"] == status


@pytest.mark.django_db
def test_repair_proposal_approve_and_defer(booking, mechanic_user, customer):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    mech = auth_client(mechanic_user)
    proposal = mech.post(
        f"/api/v1/bookings/{booking.id}/repair-proposal/",
        {
            "items": [
                {
                    "work_type": "oil_change",
                    "description": "Engine oil",
                    "labour_amount": "250.00",
                    "parts_amount": "400.00",
                },
                {
                    "work_type": "air_filter",
                    "description": "Air filter",
                    "labour_amount": "100.00",
                    "parts_amount": "150.00",
                },
            ]
        },
        format="json",
    )
    assert proposal.status_code == 200, proposal.data
    assert proposal.data["status"] == "awaiting_repair_approval"
    options = {row["work_type"]: row for row in proposal.data["repair_options"]}

    cust = auth_client(customer)
    decide = cust.post(
        f"/api/v1/bookings/{booking.id}/decide-repairs/",
        {
            "decisions": [
                {"id": options["oil_change"]["id"], "decision": "approve"},
                {"id": options["air_filter"]["id"], "decision": "defer"},
            ]
        },
        format="json",
    )
    assert decide.status_code == 200, decide.data
    assert decide.data["status"] == "in_service"
    decisions = {row["work_type"]: row["customer_decision"] for row in decide.data["repair_options"]}
    assert decisions["oil_change"] == "approved"
    assert decisions["air_filter"] == "deferred"


@pytest.mark.django_db
def test_estimate_blocked_until_repair_approved(booking, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    mech = auth_client(mechanic_user)
    estimate = mech.post(
        f"/api/v1/bookings/{booking.id}/estimate/",
        {
            "items": [
                {
                    "item_type": "labour",
                    "description": "Oil change labour",
                    "quantity": 1,
                    "unit_price": "250.00",
                }
            ]
        },
        format="json",
    )
    assert estimate.status_code == 400
    booking.refresh_from_db()
    assert booking.status == Booking.Status.IN_SERVICE


@pytest.mark.django_db
def test_customer_can_cancel_while_requested(booking, customer):
    client = auth_client(customer)
    res = client.post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Changed plans"},
        format="json",
    )
    assert res.status_code == 200, res.data
    assert res.data["status"] == "cancelled"


@pytest.mark.django_db
def test_repair_finished_requires_approved_repair(booking, mechanic_user, customer):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
    booking.refresh_from_db()
    assert booking.status == Booking.Status.REPAIR_FINISHED
