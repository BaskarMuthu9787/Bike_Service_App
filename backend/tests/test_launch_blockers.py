"""Each test tries the attack that used to work."""

import json

import pytest
from django.contrib.auth import get_user_model

from apps.mechanics.models import MechanicProfile, MechanicWorkshopMember
from apps.payments.models import Payment
from conftest import auth_client

pytestmark = pytest.mark.django_db
User = get_user_model()

TEAM = "/api/v1/mechanics/team/members/"


def test_no_razorpay_order_without_keys(booking, customer, settings):
    settings.ALLOW_TEST_PAYMENTS = False
    order = auth_client(customer).post(
        "/api/v1/payments/create-order/",
        {"booking_id": booking.id, "purpose": "advance"},
        format="json",
    )
    assert order.status_code == 400
    assert not Payment.objects.exists()


@pytest.mark.parametrize("live_keys", [True, False])
def test_a_pretend_order_cannot_be_marked_paid(booking, customer, settings, monkeypatch, live_keys):
    client = auth_client(customer)
    order = client.post(
        "/api/v1/payments/create-order/",
        {"booking_id": booking.id, "purpose": "advance"},
        format="json",
    ).data["order_id"]
    if live_keys:
        monkeypatch.setattr("apps.payments.services.get_razorpay_client", lambda: object())
    else:
        settings.ALLOW_TEST_PAYMENTS = False
    paid = client.post(
        "/api/v1/payments/verify/",
        {"razorpay_order_id": order, "razorpay_payment_id": "x", "razorpay_signature": "x"},
        format="json",
    )
    assert paid.status_code == 400
    booking.refresh_from_db()
    assert booking.advance_paid == 0


@pytest.fixture
def second_mechanic_user():
    user = User.objects.create_user(
        email="other.mechanic@test.com",
        password="Mine@12345",
        first_name="Other",
        last_name="Mechanic",
        phone="9000000166",
        role=User.Role.MECHANIC,
    )
    MechanicProfile.objects.create(user=user, experience_years=9, bio="Own workshop")
    return user


def test_owner_cannot_take_over_another_mechanic(mechanic_user, second_mechanic_user):
    before = MechanicProfile.objects.filter(user=second_mechanic_user).values().get()
    taken = auth_client(mechanic_user).post(
        TEAM,
        {
            "display_name": "Victim",
            "phone": second_mechanic_user.phone,
            "email": second_mechanic_user.email,
            "password": "Attacker@1",
        },
        format="json",
    )
    assert taken.status_code == 400
    second_mechanic_user.refresh_from_db()
    assert second_mechanic_user.check_password("Mine@12345")
    assert MechanicProfile.objects.filter(user=second_mechanic_user).values().get() == before
    assert not MechanicWorkshopMember.objects.filter(member_user=second_mechanic_user).exists()


def test_adding_a_colleague_again_keeps_their_password(mechanic_user, colleague_user):
    old = colleague_user.password
    again = auth_client(mechanic_user).post(
        TEAM,
        {"display_name": "Same", "phone": colleague_user.phone, "password": "Changed@123"},
        format="json",
    )
    assert again.status_code == 201, again.data
    colleague_user.refresh_from_db()
    assert colleague_user.password == old


def test_new_colleague_needs_their_own_password(mechanic_user):
    made = auth_client(mechanic_user).post(
        TEAM, {"display_name": "New", "phone": "9000000177"}, format="json"
    )
    assert made.status_code == 400
    # Email is optional: leaving it out used to crash.
    made = auth_client(mechanic_user).post(
        TEAM, {"display_name": "New", "phone": "9000000177", "password": "Own@12345"}, format="json"
    )
    assert made.status_code == 201, made.data


def test_customers_never_receive_private_mechanic_details(booking, customer, mechanic_user):
    MechanicProfile.objects.filter(user=mechanic_user).update(
        aadhaar_number="999988887777",
        license_number="TN-SECRET",
        upi_id="secret@upi",
        is_online=True,
        base_latitude="13.040000",
        base_longitude="80.233000",
    )
    client = auth_client(customer)
    nearby = client.get("/api/v1/mechanics/nearby/?lat=13.04&lng=80.233&radius_km=50")
    detail = client.get(f"/api/v1/bookings/{booking.id}/")
    assert nearby.data and detail.data["mechanic_detail"]["user"]["full_name"]
    for response in (nearby, detail):
        text = json.dumps(response.json())
        for secret in ("999988887777", "TN-SECRET", "secret@upi", mechanic_user.email, "fcm_token"):
            assert secret not in text
    own = auth_client(User.objects.get(pk=mechanic_user.pk)).get("/api/v1/mechanics/me/").data
    assert own["aadhaar_number"] == "999988887777"
