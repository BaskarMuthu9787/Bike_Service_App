from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.bookings.models import Booking
from apps.mechanics.models import MechanicProfile
from apps.notifications.models import Notification
from conftest import auth_client, booking_payload


@pytest.mark.django_db
def test_mechanic_reject_requires_reason_and_notifies_customer(booking, customer, mechanic_user):
    missing = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/reject/",
        {},
        format="json",
    )
    assert missing.status_code == 400

    res = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/reject/",
        {"reason": "Too far for pickup"},
        format="json",
    )
    assert res.status_code == 200, res.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.REJECTED
    assert booking.rejection_reason == "Too far for pickup"
    assert Notification.objects.filter(user=customer, title="Request rejected").exists()


@pytest.mark.django_db
def test_other_mechanic_cannot_reject_preferred_request(booking, mechanic_user):
    other = mechanic_user.__class__.objects.create_user(
        email="phase1.mechanic2@test.com",
        password="Test@12345",
        first_name="Other",
        last_name="Mechanic",
        phone="9000000199",
        role=mechanic_user.role,
        is_verified=True,
    )
    MechanicProfile.objects.create(
        user=other,
        experience_years=3,
        bio="Other workshop",
        service_radius_km=15,
        base_latitude=Decimal("13.006000"),
        base_longitude=Decimal("80.257000"),
        current_latitude=Decimal("13.006000"),
        current_longitude=Decimal("80.257000"),
        serves_bike=True,
        is_online=True,
        last_seen_at=timezone.now(),
        approval_status=MechanicProfile.ApprovalStatus.APPROVED,
    )
    res = auth_client(other).post(
        f"/api/v1/bookings/{booking.id}/reject/",
        {"reason": "Busy today"},
        format="json",
    )
    assert res.status_code == 400
    booking.refresh_from_db()
    assert booking.status == Booking.Status.REQUESTED


@pytest.mark.django_db
def test_colleague_cannot_reject_request(booking, colleague_user):
    res = auth_client(colleague_user).post(
        f"/api/v1/bookings/{booking.id}/reject/",
        {"reason": "Cannot take this"},
        format="json",
    )
    assert res.status_code == 403


@pytest.mark.django_db
def test_requested_booking_times_out_and_cannot_be_accepted(
    booking, customer, mechanic_user
):
    booking.request_expires_at = timezone.now() - timedelta(minutes=1)
    booking.save(update_fields=["request_expires_at", "updated_at"])

    detail = auth_client(customer).get(f"/api/v1/bookings/{booking.id}/")
    assert detail.status_code == 200, detail.data
    assert detail.data["status"] == "timed_out"
    booking.refresh_from_db()
    assert booking.status == Booking.Status.TIMED_OUT
    assert Notification.objects.filter(user=customer, title="Request timed out").exists()

    accept = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/accept/",
        {},
        format="json",
    )
    assert accept.status_code == 400
    booking.refresh_from_db()
    assert booking.status == Booking.Status.TIMED_OUT


@pytest.mark.django_db
def test_customer_can_rebook_after_reject(booking, customer, bike, mechanic, mechanic_user):
    rejected = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/reject/",
        {"reason": "Workshop full"},
        format="json",
    )
    assert rejected.status_code == 200, rejected.data

    created = auth_client(customer).post(
        "/api/v1/bookings/",
        booking_payload(bike, preferred_mechanic=mechanic.id),
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["status"] == "requested"
    assert created.data["id"] != booking.id
    assert created.data["request_expires_at"]
