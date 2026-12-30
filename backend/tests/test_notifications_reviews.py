import pytest

from apps.notifications.models import Notification
from conftest import (
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
)


@pytest.mark.django_db
def test_customer_lists_and_marks_notification_read(customer, mechanic_user, booking):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    Notification.objects.create(
        user=customer,
        title="Repair approval needed",
        body="Please review",
        data={"booking_id": booking.id},
    )
    client = auth_client(customer)
    listed = client.get("/api/v1/notifications/")
    assert listed.status_code == 200
    assert len(listed.data) >= 1
    note_id = listed.data[0]["id"]
    marked = client.post(f"/api/v1/notifications/{note_id}/read/", {}, format="json")
    assert marked.status_code == 200
    assert marked.data["is_read"] is True


@pytest.mark.django_db
def test_review_requires_paid_or_closed_booking(booking, customer, mechanic_user):
    client = auth_client(customer)
    early = client.post(
        "/api/v1/reviews/",
        {"booking": booking.id, "rating": 5, "comment": "Too soon"},
        format="json",
    )
    assert early.status_code == 400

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
    init = client.post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )
    assert init.status_code == 201, init.data
    payment_id = init.data["payment"]["id"]
    client.post("/api/v1/payments/upi/report/", {"payment_id": payment_id}, format="json")
    confirm = mech.post("/api/v1/payments/upi/confirm/", {"payment_id": payment_id}, format="json")
    assert confirm.status_code == 200, confirm.data

    created = client.post(
        "/api/v1/reviews/",
        {"booking": booking.id, "rating": 5, "comment": "Good service"},
        format="json",
    )
    assert created.status_code in (200, 201), created.data
    assert created.data["rating"] == 5

    booking.refresh_from_db()
    listed = client.get(f"/api/v1/reviews/mechanic/{booking.mechanic_id}/")
    assert listed.status_code == 200
