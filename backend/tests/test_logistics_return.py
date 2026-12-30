import pytest

from apps.bookings.models import Booking
from conftest import (
    accept_pickup_booking,
    auth_client,
    create_pickup_booking,
    pay_pickup_job,
    set_status,
)


@pytest.mark.django_db
def test_owner_shares_trip_while_on_the_way(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    owner = auth_client(mechanic_user)
    moved = set_status(owner, booking.id, "on_the_way")
    assert moved.status_code == 200, moved.data

    shared = owner.post(f"/api/v1/bookings/{booking.id}/share-trip/", {}, format="json")
    assert shared.status_code == 200, shared.data
    assert shared.data["trip_share_url"]
    assert "google.com/maps" in shared.data["trip_share_url"]
    assert shared.data["trip_share_leg"] == "pickup"


@pytest.mark.django_db
def test_share_trip_rejected_before_travel(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    owner = auth_client(mechanic_user)
    shared = owner.post(f"/api/v1/bookings/{booking.id}/share-trip/", {}, format="json")
    assert shared.status_code in (400, 403)


@pytest.mark.django_db
def test_doorstep_return_flow_after_payment(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    booking = pay_pickup_job(booking, customer, mechanic_user, drop_mode="return_to_pickup")
    assert booking.status == Booking.Status.PAID
    assert booking.drop_mode == "return_to_pickup"

    owner = auth_client(mechanic_user)
    started = owner.post(f"/api/v1/bookings/{booking.id}/start-return-trip/", {}, format="json")
    assert started.status_code == 200, started.data
    assert started.data["status"] == "return_from_workshop"

    for status in ("return_on_the_way", "return_delivered", "closed"):
        res = set_status(owner, booking.id, status)
        assert res.status_code == 200, res.data
        assert res.data["status"] == status


@pytest.mark.django_db
def test_workshop_pickup_closes_without_return_trip(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    booking = pay_pickup_job(booking, customer, mechanic_user, drop_mode="workshop_pickup")
    owner = auth_client(mechanic_user)
    blocked = owner.post(f"/api/v1/bookings/{booking.id}/start-return-trip/", {}, format="json")
    assert blocked.status_code == 400
    closed = set_status(owner, booking.id, "closed")
    assert closed.status_code == 200, closed.data
    assert closed.data["status"] == "closed"
