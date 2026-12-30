import os
from decimal import Decimal
from unittest.mock import patch

import django
import pytest
from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
os.environ.setdefault("USE_SQLITE", "true")
os.environ.setdefault("CHANNEL_INMEMORY", "true")

django.setup()

User = get_user_model()


def pytest_configure():
    settings.DEBUG = False
    settings.ALLOW_TEST_PAYMENTS = True


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def customer(db):
    return User.objects.create_user(
        email="phase1.customer@test.com",
        password="Test@12345",
        first_name="Phase",
        last_name="Customer",
        phone="9000000101",
        role=User.Role.CUSTOMER,
        is_verified=True,
    )


@pytest.fixture
def other_customer(db):
    return User.objects.create_user(
        email="phase1.other@test.com",
        password="Test@12345",
        first_name="Other",
        last_name="Customer",
        phone="9000000102",
        role=User.Role.CUSTOMER,
        is_verified=True,
    )


@pytest.fixture
def admin_user(db):
    return User.objects.create_user(
        email="phase2.admin@test.com",
        password="Test@12345",
        first_name="Phase",
        last_name="Admin",
        phone="9000000105",
        role=User.Role.ADMIN,
        is_verified=True,
        is_staff=True,
    )


@pytest.fixture
def super_admin_user(db):
    return User.objects.create_user(
        email="phase2.super@test.com",
        password="Test@12345",
        first_name="Phase",
        last_name="Super",
        phone="9000000106",
        role=User.Role.SUPER_ADMIN,
        is_verified=True,
    )


@pytest.fixture
def shop_owner_user(db):
    return User.objects.create_user(
        email="phase4.shop@test.com",
        password="Test@12345",
        first_name="Phase",
        last_name="Shop",
        phone="9000000107",
        role=User.Role.SHOP_OWNER,
        is_verified=True,
    )


@pytest.fixture
def mechanic_user(db):
    from apps.mechanics.models import MechanicProfile

    user = User.objects.create_user(
        email="phase1.mechanic@test.com",
        password="Test@12345",
        first_name="Phase",
        last_name="Mechanic",
        phone="9000000103",
        role=User.Role.MECHANIC,
        is_verified=True,
    )
    MechanicProfile.objects.create(
        user=user,
        experience_years=5,
        bio="Phase 1 test workshop",
        service_areas=["Adyar"],
        service_radius_km=15,
        base_latitude=Decimal("13.006000"),
        base_longitude=Decimal("80.257000"),
        current_latitude=Decimal("13.006000"),
        current_longitude=Decimal("80.257000"),
        serves_bike=True,
        serves_car=True,
        is_online=True,
        last_seen_at=timezone.now(),
        approval_status=MechanicProfile.ApprovalStatus.APPROVED,
        upi_id="phasemech@upi",
        upi_display_name="Phase Mechanic",
    )
    return user


@pytest.fixture
def mechanic(mechanic_user):
    return mechanic_user.mechanic_profile


@pytest.fixture
def colleague_user(db, mechanic):
    from apps.mechanics.models import MechanicProfile, MechanicWorkshopMember

    user = User.objects.create_user(
        email="phase1.colleague@test.com",
        password="Test@12345",
        first_name="Phase",
        last_name="Colleague",
        phone="9000000104",
        role=User.Role.MECHANIC,
        is_verified=True,
    )
    MechanicProfile.objects.create(
        user=user,
        experience_years=1,
        bio="Workshop colleague",
        service_areas=["Adyar"],
        serves_bike=True,
        is_online=False,
        approval_status=MechanicProfile.ApprovalStatus.APPROVED,
    )
    MechanicWorkshopMember.objects.create(
        owner_profile=mechanic,
        member_user=user,
        display_name="Phase Colleague",
        phone="9000000104",
        is_active=True,
    )
    return user


@pytest.fixture
def bike(db, customer):
    from apps.bikes.models import Bike

    return Bike.objects.create(
        owner=customer,
        brand="Honda",
        model="Activa",
        year=2022,
        registration_number="TN09PH1001",
        is_primary=True,
        created_by=customer,
    )


@pytest.fixture
def car(db, customer):
    from apps.bikes.models import Car

    return Car.objects.create(
        owner=customer,
        brand="Hyundai",
        model="i20",
        year=2021,
        registration_number="TN09PH2001",
        is_primary=True,
        created_by=customer,
    )


@pytest.fixture
def mock_road_route():
    with patch("apps.bookings.logistics.driving_route") as mock_route:
        mock_route.return_value = {
            "found": True,
            "distance_km": 5.0,
            "duration_min": 12,
            "positions": [[13.006, 80.257], [13.010, 80.260]],
        }
        yield mock_route


def booking_payload(bike, *, service_mode="workshop_visit", preferred_mechanic=None):
    payload = {
        "vertical": "bike",
        "bike": bike.id,
        "service_type": "oil_change",
        "issue_description": "Engine oil change needed",
        "address_line": "Adyar, Chennai",
        "city": "Chennai",
        "pincode": "600020",
        "latitude": "13.006000",
        "longitude": "80.257000",
        "service_mode": service_mode,
        "is_immediate": True,
    }
    if preferred_mechanic is not None:
        payload["preferred_mechanic"] = preferred_mechanic
    return payload


@pytest.fixture
def booking(db, api_client, customer, bike, mechanic):
    api_client.force_authenticate(customer)
    res = api_client.post(
        "/api/v1/bookings/",
        booking_payload(bike, preferred_mechanic=mechanic.id),
        format="json",
    )
    assert res.status_code == 201, res.data
    from apps.bookings.models import Booking

    return Booking.objects.get(pk=res.data["id"])


def auth_client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def handover_photo(name="bike.jpg"):
    from django.core.files.uploadedfile import SimpleUploadedFile

    return SimpleUploadedFile(name, b"photo-bytes", content_type="image/jpeg")


def submit_handover(client, booking_id, *, photos=2, **overrides):
    data = {"odometer_km": 12500, "fuel_level": "half", **overrides}
    data["photos"] = [handover_photo(f"side{i}.jpg") for i in range(photos)]
    return client.post(f"/api/v1/bookings/{booking_id}/handover/", data, format="multipart")


def latest_handover_otp(booking_id):
    """The code exactly as the customer reads it in the app."""
    from apps.notifications.models import Notification

    note = Notification.objects.filter(
        data__event="handover_otp", data__booking_id=booking_id
    ).first()
    return note.title.split(": ")[1]


def complete_handover(client, booking_id):
    sent = submit_handover(client, booking_id)
    assert sent.status_code == 200, sent.data
    verified = client.post(
        f"/api/v1/bookings/{booking_id}/handover/verify/",
        {"otp": latest_handover_otp(booking_id)},
        format="json",
    )
    assert verified.status_code == 200, verified.data
    return verified


def set_status(client, booking_id, status, note="", *, handover=True):
    if handover and status in ("vehicle_picked_up", "return_delivered"):
        complete_handover(client, booking_id)
    return client.post(
        f"/api/v1/bookings/{booking_id}/status/",
        {"status": status, "note": note},
        format="json",
    )


def advance_workshop_visit_to_in_service(mechanic_user, booking):
    client = auth_client(mechanic_user)
    accept = client.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200, accept.data
    for status in ("on_the_way", "in_service"):
        res = set_status(client, booking.id, status)
        assert res.status_code == 200, res.data
    booking.refresh_from_db()
    return booking


def create_pickup_booking(api_client, customer, bike, mechanic):
    api_client.force_authenticate(customer)
    res = api_client.post(
        "/api/v1/bookings/",
        booking_payload(bike, service_mode="pickup", preferred_mechanic=mechanic.id),
        format="json",
    )
    assert res.status_code == 201, res.data
    from apps.bookings.models import Booking

    return Booking.objects.get(pk=res.data["id"])


def accept_pickup_booking(mechanic_user, booking):
    client = auth_client(mechanic_user)
    accept = client.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200, accept.data
    booking.refresh_from_db()
    return booking


def approve_repairs_and_finish(mechanic_user, customer, booking):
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
    options = proposal.data["repair_options"]
    decisions = []
    for opt in options:
        decision = "approve" if opt["work_type"] == "oil_change" else "defer"
        decisions.append({"id": opt["id"], "decision": decision})
    cust = auth_client(customer)
    decide = cust.post(
        f"/api/v1/bookings/{booking.id}/decide-repairs/",
        {"decisions": decisions},
        format="json",
    )
    assert decide.status_code == 200, decide.data
    finished = set_status(mech, booking.id, "repair_finished")
    assert finished.status_code == 200, finished.data
    booking.refresh_from_db()
    return booking


def pay_pickup_job(booking, customer, mechanic_user, drop_mode="return_to_pickup"):
    mech = auth_client(mechanic_user)
    for status in (
        "on_the_way",
        "vehicle_picked_up",
        "on_the_way_to_workshop",
        "in_service",
    ):
        res = set_status(mech, booking.id, status)
        assert res.status_code == 200, res.data
    approve_repairs_and_finish(mechanic_user, customer, booking)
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
    assert estimate.status_code == 200, estimate.data
    cust = auth_client(customer)
    pref = cust.post(
        f"/api/v1/bookings/{booking.id}/return-preference/",
        {"drop_mode": drop_mode},
        format="json",
    )
    assert pref.status_code == 200, pref.data
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    report = cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    assert report.status_code == 200, report.data
    confirm = mech.post("/api/v1/payments/upi/confirm/", {"payment_id": payment_id}, format="json")
    assert confirm.status_code == 200, confirm.data
    booking.refresh_from_db()
    return booking
