import pytest

from apps.bookings.models import Booking, EstimateLineItem
from apps.mechanics.models import MechanicWorkshopMember
from apps.notifications.models import Notification
from conftest import (
    accept_pickup_booking,
    advance_workshop_visit_to_in_service,
    auth_client,
    create_pickup_booking,
    set_status,
)


@pytest.mark.django_db
def test_customer_cancel_after_accept_requires_reason_and_adds_fee(
    booking, customer, mechanic, mechanic_user
):
    auth_client(mechanic_user).post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    missing = auth_client(customer).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {},
        format="json",
    )
    assert missing.status_code == 400

    res = auth_client(customer).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Need the bike tomorrow"},
        format="json",
    )
    assert res.status_code == 200, res.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.CANCELLED
    assert booking.cancellation_reason == "Need the bike tomorrow"
    assert booking.cancellation_fee > 0
    assert EstimateLineItem.objects.filter(
        booking=booking, description="Cancellation fee"
    ).exists()
    assert Notification.objects.filter(user=mechanic.user, title="Booking cancelled").exists()


@pytest.mark.django_db
def test_mechanic_can_cancel_after_accept(booking, customer, mechanic_user):
    auth_client(mechanic_user).post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    res = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Workshop overloaded"},
        format="json",
    )
    assert res.status_code == 200, res.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.CANCELLED
    assert Notification.objects.filter(user=customer, title="Booking cancelled").exists()


@pytest.mark.django_db
def test_colleague_cannot_cancel_after_accept(booking, mechanic_user, colleague_user):
    auth_client(mechanic_user).post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    res = auth_client(colleague_user).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Cannot do this"},
        format="json",
    )
    assert res.status_code in (403, 404)
    booking.refresh_from_db()
    assert booking.status == Booking.Status.ACCEPTED


@pytest.mark.django_db
def test_assigned_colleague_cannot_cancel_after_accept(
    api_client, customer, bike, mechanic, mechanic_user, colleague_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    member_id = MechanicWorkshopMember.objects.get(member_user=colleague_user).id
    assigned = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": member_id},
        format="json",
    )
    assert assigned.status_code == 200, assigned.data
    res = auth_client(colleague_user).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Cannot do this"},
        format="json",
    )
    assert res.status_code == 403
    booking.refresh_from_db()
    assert booking.status == Booking.Status.ACCEPTED


@pytest.mark.django_db
def test_cancel_after_pickup_starts_return_then_cancels(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    accept_pickup_booking(mechanic_user, booking)
    mech = auth_client(mechanic_user)
    for status in ("on_the_way", "vehicle_picked_up"):
        stepped = set_status(mech, booking.id, status)
        assert stepped.status_code == 200, stepped.data

    cancel = auth_client(customer).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Please return the bike"},
        format="json",
    )
    assert cancel.status_code == 200, cancel.data
    booking.refresh_from_db()
    assert booking.cancellation_return_pending is True
    assert booking.status == Booking.Status.RETURN_FROM_WORKSHOP
    assert booking.drop_mode == Booking.DropMode.RETURN_TO_PICKUP
    assert booking.status != Booking.Status.CANCELLED

    for status in ("return_on_the_way", "return_delivered"):
        stepped = set_status(mech, booking.id, status)
        assert stepped.status_code == 200, stepped.data

    booking.refresh_from_db()
    assert booking.status == Booking.Status.CANCELLED
    assert booking.cancellation_return_pending is False


@pytest.mark.django_db
def test_workshop_visit_cancel_in_service_waits_for_handover(
    booking, customer, mechanic_user
):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    cancel = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Customer asked to stop"},
        format="json",
    )
    assert cancel.status_code == 200, cancel.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.IN_SERVICE
    assert booking.cancellation_return_pending is True

    done = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/complete-cancel-return/",
        {},
        format="json",
    )
    assert done.status_code == 200, done.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.CANCELLED
    assert booking.cancellation_return_pending is False
    assert Notification.objects.filter(user=customer, title="Booking cancelled").exists()
