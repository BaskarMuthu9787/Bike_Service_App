import pytest
from django.contrib.auth import get_user_model

from apps.mechanics.models import MechanicProfile
from conftest import auth_client

User = get_user_model()


@pytest.mark.django_db
def test_customer_can_register_mechanic_profile(customer):
    client = auth_client(customer)
    res = client.post(
        "/api/v1/mechanics/register/",
        {
            "experience_years": 4,
            "bio": "Doorstep bike service",
            "service_areas": ["Adyar"],
            "base_latitude": "13.006000",
            "base_longitude": "80.257000",
        },
        format="json",
    )
    assert res.status_code == 201, res.data
    customer.refresh_from_db()
    assert customer.role == "mechanic"
    assert MechanicProfile.objects.filter(user=customer).exists()


@pytest.mark.django_db
def test_mechanic_me_availability_and_location(mechanic_user):
    client = auth_client(mechanic_user)
    me = client.get("/api/v1/mechanics/me/")
    assert me.status_code == 200
    assert me.data["approval_status"] == "approved"

    offline = client.post("/api/v1/mechanics/availability/", {"is_online": False}, format="json")
    assert offline.status_code == 200, offline.data
    assert offline.data["is_online"] is False

    online = client.post("/api/v1/mechanics/availability/", {"is_online": True}, format="json")
    assert online.status_code == 200
    assert online.data["is_online"] is True

    located = client.post(
        "/api/v1/mechanics/location/",
        {"latitude": 13.01, "longitude": 80.26},
        format="json",
    )
    assert located.status_code == 200, located.data
    assert float(located.data["current_latitude"]) == 13.01


@pytest.mark.django_db
def test_unapproved_mechanic_cannot_go_online(mechanic_user):
    profile = mechanic_user.mechanic_profile
    profile.approval_status = MechanicProfile.ApprovalStatus.PENDING
    profile.is_online = False
    profile.save(update_fields=["approval_status", "is_online", "updated_at"])
    client = auth_client(mechanic_user)
    res = client.post("/api/v1/mechanics/availability/", {"is_online": True}, format="json")
    assert res.status_code == 400


@pytest.mark.django_db
def test_nearby_mechanics_and_open_requests(customer, mechanic, booking, mechanic_user):
    cust = auth_client(customer)
    nearby = cust.get("/api/v1/mechanics/nearby/?lat=13.006&lng=80.257&radius_km=10&vertical=bike")
    assert nearby.status_code == 200
    assert any(row["id"] == mechanic.id for row in nearby.data)

    missing = cust.get("/api/v1/mechanics/nearby/")
    assert missing.status_code == 400

    mech = auth_client(mechanic_user)
    requests = mech.get("/api/v1/bookings/nearby-requests/")
    assert requests.status_code == 200
    assert any(row["id"] == booking.id for row in requests.data)


@pytest.mark.django_db
def test_customer_cannot_read_mechanic_me(customer):
    res = auth_client(customer).get("/api/v1/mechanics/me/")
    assert res.status_code == 403
