import pytest

from apps.bookings.models import Booking
from apps.mechanics.models import MechanicProfile
from conftest import auth_client, set_status


def _car_payload(car, preferred_mechanic=None):
    payload = {
        "vertical": "car",
        "car": car.id,
        "service_type": "periodic_service",
        "issue_description": "Periodic car service",
        "address_line": "Adyar, Chennai",
        "city": "Chennai",
        "pincode": "600020",
        "latitude": "13.006000",
        "longitude": "80.257000",
        "service_mode": "workshop_visit",
        "is_immediate": True,
        "estimated_days": 2,
    }
    if preferred_mechanic is not None:
        payload["preferred_mechanic"] = preferred_mechanic
    return payload


@pytest.mark.django_db
def test_customer_creates_car_booking(customer, car, mechanic):
    client = auth_client(customer)
    res = client.post(
        "/api/v1/bookings/",
        _car_payload(car, preferred_mechanic=mechanic.id),
        format="json",
    )
    assert res.status_code == 201, res.data
    assert res.data["vertical"] == "car"
    assert res.data["car"] == car.id
    assert res.data["status"] == "requested"


@pytest.mark.django_db
def test_car_booking_requires_car(customer, bike):
    client = auth_client(customer)
    res = client.post(
        "/api/v1/bookings/",
        {
            "vertical": "car",
            "bike": bike.id,
            "service_type": "periodic_service",
            "issue_description": "Missing car",
            "address_line": "Adyar",
            "city": "Chennai",
            "latitude": "13.006000",
            "longitude": "80.257000",
            "is_immediate": True,
        },
        format="json",
    )
    assert res.status_code == 400


@pytest.mark.django_db
def test_mechanic_accepts_car_booking(customer, car, mechanic, mechanic_user):
    cust = auth_client(customer)
    created = cust.post(
        "/api/v1/bookings/",
        _car_payload(car, preferred_mechanic=mechanic.id),
        format="json",
    )
    assert created.status_code == 201, created.data
    booking_id = created.data["id"]

    owner = auth_client(mechanic_user)
    accepted = owner.post(f"/api/v1/bookings/{booking_id}/accept/", {}, format="json")
    assert accepted.status_code == 200, accepted.data
    moved = set_status(owner, booking_id, "on_the_way")
    assert moved.status_code == 200, moved.data
    in_service = set_status(owner, booking_id, "in_service")
    assert in_service.status_code == 200, in_service.data
    booking = Booking.objects.get(pk=booking_id)
    assert booking.status == Booking.Status.IN_SERVICE


@pytest.mark.django_db
def test_bike_only_mechanic_cannot_accept_car_job(customer, car, mechanic, mechanic_user):
    mechanic.serves_car = False
    mechanic.save(update_fields=["serves_car", "updated_at"])
    cust = auth_client(customer)
    created = cust.post("/api/v1/bookings/", _car_payload(car), format="json")
    assert created.status_code == 201, created.data

    owner = auth_client(mechanic_user)
    accepted = owner.post(f"/api/v1/bookings/{created.data['id']}/accept/", {}, format="json")
    assert accepted.status_code == 400
    booking = Booking.objects.get(pk=created.data["id"])
    assert booking.status == Booking.Status.REQUESTED
    mechanic.serves_car = True
    mechanic.save(update_fields=["serves_car", "updated_at"])
    assert mechanic.approval_status == MechanicProfile.ApprovalStatus.APPROVED
