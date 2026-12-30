import pytest

from apps.payments.models import Coupon, Payment
from conftest import (
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
)


@pytest.mark.django_db
def test_advance_upi_on_requested_booking(booking, customer, mechanic_user):
    cust = auth_client(customer)
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "advance", "channel": "gpay"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    pending = cust.get(f"/api/v1/payments/upi/pending/?booking_id={booking.id}&purpose=advance")
    assert pending.status_code == 200
    assert pending.data["payment"]["id"] == payment_id

    report = cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    assert report.status_code == 200, report.data
    confirm = auth_client(mechanic_user).post(
        "/api/v1/payments/upi/confirm/",
        {"payment_id": payment_id},
        format="json",
    )
    assert confirm.status_code == 200, confirm.data
    booking.refresh_from_db()
    assert booking.advance_paid > 0
    assert booking.status == "requested"


@pytest.mark.django_db
def test_razorpay_dev_order_and_verify(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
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
    assert estimate.status_code == 200, estimate.data

    cust = auth_client(customer)
    order = cust.post(
        "/api/v1/payments/create-order/",
        {"booking_id": booking.id, "purpose": "final"},
        format="json",
    )
    assert order.status_code == 201, order.data
    order_id = order.data["order_id"]
    verified = cust.post(
        "/api/v1/payments/verify/",
        {
            "razorpay_order_id": order_id,
            "razorpay_payment_id": "pay_dev_phase3",
            "razorpay_signature": "dev",
        },
        format="json",
    )
    assert verified.status_code == 200, verified.data
    payment = Payment.objects.get(razorpay_order_id=order_id)
    assert payment.status == Payment.Status.CAPTURED

    history = cust.get("/api/v1/payments/history/")
    assert history.status_code == 200
    assert any(row["id"] == payment.id for row in history.data)

    invoice = cust.get(f"/api/v1/payments/{payment.id}/invoice/")
    assert invoice.status_code == 200


@pytest.mark.django_db
def test_admin_refund_and_coupon_create(booking, customer, mechanic_user, admin_user):
    cust = auth_client(customer)
    init = cust.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "advance", "channel": "phonepe"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    cust.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    auth_client(mechanic_user).post(
        "/api/v1/payments/upi/confirm/",
        {"payment_id": payment_id},
        format="json",
    )

    denied = cust.post(f"/api/v1/payments/{payment_id}/refund/", {}, format="json")
    assert denied.status_code == 403

    admin = auth_client(admin_user)
    refunded = admin.post(f"/api/v1/payments/{payment_id}/refund/", {}, format="json")
    assert refunded.status_code == 200, refunded.data
    payment = Payment.objects.get(pk=payment_id)
    assert payment.status == Payment.Status.REFUNDED

    created = admin.post(
        "/api/v1/payments/coupons/",
        {
            "code": "PHASE3",
            "description": "Phase 3 coupon",
            "discount_percent": "10.00",
            "is_active": True,
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    listed = cust.get("/api/v1/payments/coupons/")
    assert listed.status_code == 200
    assert Coupon.objects.filter(code="PHASE3").exists()
