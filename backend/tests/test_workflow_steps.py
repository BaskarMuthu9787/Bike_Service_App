"""Workflow plan, steps 1-9. One section per step; run one with e.g. `pytest -k step6`."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.bookings.models import Booking, BookingMedia, HandoverRecord
from apps.mechanics.models import MechanicWorkshopMember
from apps.notifications.models import Notification
from apps.payments.models import Payment, PaymentDispute, RefundRequest
from conftest import (
    accept_pickup_booking,
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
    booking_payload,
    create_pickup_booking,
    set_status,
)

pytestmark = pytest.mark.django_db

PICKUP_TO_WORKSHOP = ("on_the_way", "vehicle_picked_up", "on_the_way_to_workshop", "in_service")


# ---------------------------------------------------------------- helpers


def post(user, path, body=None):
    return auth_client(user).post(f"/api/v1/{path}", body or {}, format="json")


def alert(user, event):
    return Notification.objects.filter(user=user, data__event=event).first()


def labour(price, description="Labour"):
    return {
        "item_type": "labour",
        "description": description,
        "quantity": 1,
        "unit_price": str(price),
    }


def start_upi(customer, booking, purpose="final"):
    return post(
        customer,
        "payments/upi/init/",
        {"booking_id": booking.id, "purpose": purpose, "channel": "gpay"},
    )


def report_upi(customer, booking, purpose="final"):
    started = start_upi(customer, booking, purpose)
    assert started.status_code == 201, started.data
    payment_id = started.data["payment"]["id"]
    reported = post(customer, "payments/upi/report/", {"payment_id": payment_id})
    assert reported.status_code == 200, reported.data
    return Payment.objects.get(pk=payment_id)


def pay_upi(customer, mechanic_user, booking, purpose="final"):
    payment = report_upi(customer, booking, purpose)
    confirmed = post(mechanic_user, "payments/upi/confirm/", {"payment_id": payment.id})
    assert confirmed.status_code == 200, confirmed.data
    booking.refresh_from_db()
    payment.refresh_from_db()
    return payment


def send_repair_list(mechanic_user, booking):
    sent = post(
        mechanic_user,
        f"bookings/{booking.id}/repair-proposal/",
        {
            "items": [
                {"work_type": "oil_change", "labour_amount": "250", "parts_amount": "400"},
                {"work_type": "air_filter", "labour_amount": "100", "parts_amount": "150"},
            ]
        },
    )
    assert sent.status_code == 200, sent.data
    return [option["id"] for option in sent.data["repair_options"]]


def decide(customer, booking, choices):
    return post(
        customer,
        f"bookings/{booking.id}/decide-repairs/",
        {"decisions": [{"id": i, "decision": d} for i, d in choices]},
    )


@pytest.fixture
def billed(booking, mechanic_user, customer):
    """Workshop visit with a ₹1,000 labour bill sent to the customer (total ₹1,230)."""
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
    sent = post(mechanic_user, f"bookings/{booking.id}/estimate/", {"items": [labour(1000)]})
    assert sent.status_code == 200, sent.data
    booking.refresh_from_db()
    assert booking.total_amount == Decimal("1230.00")
    return booking


@pytest.fixture
def pickup(api_client, customer, bike, mechanic, mechanic_user, mock_road_route):
    return accept_pickup_booking(
        mechanic_user, create_pickup_booking(api_client, customer, bike, mechanic)
    )



# ---------------------------------------------------------------- step 3


def test_step3_preview_shows_fee_and_advance(customer, mechanic, mock_road_route):
    def preview(mode):
        return auth_client(customer).get(
            "/api/v1/bookings/price-preview/",
            {"mechanic_id": mechanic.id, "lat": "13.0", "lng": "80.2", "service_mode": mode},
        ).data

    pickup = preview("pickup")
    assert Decimal(pickup["pickup_distance_km"]) == 5
    assert Decimal(pickup["pickup_fee"]) == 20
    assert Decimal(pickup["advance_amount"]) > 0
    visit = preview("workshop_visit")
    assert Decimal(visit["pickup_fee"]) == 0
    assert Decimal(visit["advance_amount"]) > 0


# ---------------------------------------------------------------- step 4


def test_step4_all_deferred_visit_pays_inspection_and_closes(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    ids = send_repair_list(mechanic_user, booking)
    done = decide(customer, booking, [(i, "defer") for i in ids])
    assert done.status_code == 200, done.data
    assert done.data["status"] == "waiting_approval"
    assert done.data["inspection_only"] is True
    assert [row["description"] for row in done.data["estimate_items"]] == ["Inspection fee"]
    assert Decimal(done.data["total_amount"]) == Decimal("121.77")  # 99 + 18% GST + 5% fee
    assert alert(customer, "inspection_bill_ready").data["screen"] == "billing"

    pay_upi(customer, mechanic_user, booking)
    assert booking.status == Booking.Status.CLOSED
    assert alert(mechanic_user, "inspection_bill_paid")


def test_step4_all_deferred_pickup_pays_then_vehicle_goes_back(pickup, customer, mechanic_user):
    client = auth_client(mechanic_user)
    for status in PICKUP_TO_WORKSHOP:
        assert set_status(client, pickup.id, status).status_code == 200
    ids = send_repair_list(mechanic_user, pickup)
    assert decide(customer, pickup, [(i, "defer") for i in ids]).status_code == 200
    assert start_upi(customer, pickup).status_code == 400  # return option first
    post(customer, f"bookings/{pickup.id}/return-preference/", {"drop_mode": "return_to_pickup"})
    pay_upi(customer, mechanic_user, pickup)
    assert pickup.status == Booking.Status.PAID
    assert post(mechanic_user, f"bookings/{pickup.id}/start-return-trip/").status_code == 200
    for status in ("return_on_the_way", "return_delivered", "closed"):
        assert set_status(client, pickup.id, status).status_code == 200


def test_step4_mixed_choice_keeps_repair_path(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    first, second = send_repair_list(mechanic_user, booking)
    done = decide(customer, booking, [(first, "approve"), (second, "defer")])
    assert done.data["status"] == "in_service"
    assert done.data["inspection_only"] is False


def test_step4_unanswered_job_is_not_treated_as_deferred(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    first, _ = send_repair_list(mechanic_user, booking)
    assert decide(customer, booking, [(first, "defer")]).status_code == 400
    booking.refresh_from_db()
    assert booking.status == Booking.Status.AWAITING_REPAIR_APPROVAL
    assert booking.repair_options.filter(customer_decision="deferred").count() == 0


def test_step4_owner_cannot_skip_the_customer_answer(booking, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    send_repair_list(mechanic_user, booking)
    client = auth_client(mechanic_user)
    assert set_status(client, booking.id, "waiting_approval").status_code == 400






