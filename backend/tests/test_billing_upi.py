from decimal import Decimal

import pytest

from apps.bookings.models import Booking
from apps.payments.models import Payment
from conftest import (
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
    booking_payload,
    set_status,
)


def _estimate_items():
    return {
        "items": [
            {
                "item_type": "labour",
                "description": "Oil change labour",
                "quantity": 1,
                "unit_price": "250.00",
            },
            {
                "item_type": "part",
                "description": "Engine oil 1L",
                "quantity": 1,
                "unit_price": "400.00",
            },
        ]
    }


def _prepare_workshop_bill(booking, mechanic_user, customer):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
    mech = auth_client(mechanic_user)
    estimate = mech.post(
        f"/api/v1/bookings/{booking.id}/estimate/",
        _estimate_items(),
        format="json",
    )
    assert estimate.status_code == 200, estimate.data
    booking.refresh_from_db()
    return booking


def _prepare_pickup_bill(api_client, customer, bike, mechanic, mechanic_user, mock_road_route):
    api_client.force_authenticate(customer)
    created = api_client.post(
        "/api/v1/bookings/",
        booking_payload(bike, service_mode="pickup", preferred_mechanic=mechanic.id),
        format="json",
    )
    assert created.status_code == 201, created.data
    booking = Booking.objects.get(pk=created.data["id"])
    mech = auth_client(mechanic_user)
    accept = mech.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200, accept.data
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
        _estimate_items(),
        format="json",
    )
    assert estimate.status_code == 200, estimate.data
    booking.refresh_from_db()
    return booking


@pytest.mark.django_db
def test_mechanic_submits_estimate_waiting_approval(booking, mechanic_user, customer):
    booking = _prepare_workshop_bill(booking, mechanic_user, customer)
    assert booking.status == Booking.Status.WAITING_APPROVAL
    assert booking.estimate_items.filter(is_deleted=False).count() == 2
    assert booking.total_amount > 0


@pytest.mark.django_db
def test_owner_can_adjust_bill_before_and_after_send(booking, mechanic_user, customer):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
    mech = auth_client(mechanic_user)

    before = mech.post(
        f"/api/v1/bookings/{booking.id}/adjust-bill/",
        {
            "items": [
                {
                    "item_type": "labour",
                    "description": "Adjusted labour",
                    "quantity": 1,
                    "unit_price": "300.00",
                }
            ]
        },
        format="json",
    )
    assert before.status_code == 200, before.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.REPAIR_FINISHED
    assert booking.labour_amount == Decimal("300.00")

    estimate = mech.post(
        f"/api/v1/bookings/{booking.id}/estimate/",
        _estimate_items(),
        format="json",
    )
    assert estimate.status_code == 200, estimate.data

    after = mech.post(
        f"/api/v1/bookings/{booking.id}/adjust-bill/",
        {"discount_amount": "50.00"},
        format="json",
    )
    assert after.status_code == 200, after.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.WAITING_APPROVAL
    assert booking.discount_amount == Decimal("50.00")


@pytest.mark.django_db
def test_bill_locked_after_payment(booking, mechanic_user, customer):
    booking = _prepare_workshop_bill(booking, mechanic_user, customer)
    cust = auth_client(customer)
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    report = cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    assert report.status_code == 200, report.data
    mech = auth_client(mechanic_user)
    confirm = mech.post("/api/v1/payments/upi/confirm/", {"payment_id": payment_id}, format="json")
    assert confirm.status_code == 200, confirm.data

    locked = mech.post(
        f"/api/v1/bookings/{booking.id}/adjust-bill/",
        {"discount_amount": "10.00"},
        format="json",
    )
    assert locked.status_code == 400


@pytest.mark.django_db
def test_pickup_final_upi_requires_drop_mode(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = _prepare_pickup_bill(
        api_client, customer, bike, mechanic, mechanic_user, mock_road_route
    )
    assert booking.status == Booking.Status.WAITING_APPROVAL
    assert not booking.drop_mode

    cust = auth_client(customer)
    blocked = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert blocked.status_code == 400

    pref = cust.post(
        f"/api/v1/bookings/{booking.id}/return-preference/",
        {"drop_mode": "workshop_pickup"},
        format="json",
    )
    assert pref.status_code == 200, pref.data

    allowed = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert allowed.status_code == 201, allowed.data


@pytest.mark.django_db
def test_upi_init_report_confirm_closes_workshop_visit(booking, mechanic_user, customer):
    booking = _prepare_workshop_bill(booking, mechanic_user, customer)
    cust = auth_client(customer)
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "phonepe"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]

    report = cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    assert report.status_code == 200, report.data
    payment = Payment.objects.get(pk=payment_id)
    assert payment.customer_reported_at is not None

    mech = auth_client(mechanic_user)
    confirm = mech.post("/api/v1/payments/upi/confirm/", {"payment_id": payment_id}, format="json")
    assert confirm.status_code == 200, confirm.data
    payment.refresh_from_db()
    booking.refresh_from_db()
    assert payment.status == Payment.Status.CAPTURED
    assert booking.status == Booking.Status.CLOSED


@pytest.mark.django_db
def test_pickup_stays_open_after_payment_for_return(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    booking = _prepare_pickup_bill(
        api_client, customer, bike, mechanic, mechanic_user, mock_road_route
    )
    cust = auth_client(customer)
    pref = cust.post(
        f"/api/v1/bookings/{booking.id}/return-preference/",
        {"drop_mode": "workshop_pickup"},
        format="json",
    )
    assert pref.status_code == 200, pref.data
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "paytm"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    report = cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    assert report.status_code == 200, report.data
    mech = auth_client(mechanic_user)
    confirm = mech.post("/api/v1/payments/upi/confirm/", {"payment_id": payment_id}, format="json")
    assert confirm.status_code == 200, confirm.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.PAID


@pytest.mark.django_db
def test_customer_cannot_confirm_upi(booking, mechanic_user, customer):
    booking = _prepare_workshop_bill(booking, mechanic_user, customer)
    cust = auth_client(customer)
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    confirm = cust.post("/api/v1/payments/upi/confirm/", {"payment_id": payment_id}, format="json")
    assert confirm.status_code == 403


@pytest.mark.django_db
def test_mechanic_cannot_init_upi_as_customer(booking, mechanic_user, customer):
    booking = _prepare_workshop_bill(booking, mechanic_user, customer)
    mech = auth_client(mechanic_user)
    init = mech.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert init.status_code == 403
