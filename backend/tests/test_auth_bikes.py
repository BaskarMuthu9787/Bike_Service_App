import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

User = get_user_model()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def customer(db):
    return User.objects.create_user(
        email="test@customer.com",
        password="Test@12345",
        first_name="Test",
        role=User.Role.CUSTOMER,
        is_verified=True,
    )


@pytest.mark.django_db
def test_register_login(api_client):
    res = api_client.post(
        "/api/v1/auth/register/",
        {
            "email": "new@user.com",
            "password": "Secure@123",
            "first_name": "New",
            "last_name": "User",
            "phone": "9999999999",
        },
        format="json",
    )
    assert res.status_code == 201
    assert "access" in res.data

    res = api_client.post(
        "/api/v1/auth/login/",
        {"email": "new@user.com", "password": "Secure@123"},
        format="json",
    )
    assert res.status_code == 200
    assert res.data["user"]["email"] == "new@user.com"


@pytest.mark.django_db
def test_bike_crud(api_client, customer):
    api_client.force_authenticate(customer)
    res = api_client.post(
        "/api/v1/bikes/",
        {
            "brand": "Honda",
            "model": "Activa",
            "year": 2022,
            "registration_number": "TN09AB1234",
            "is_primary": True,
        },
        format="json",
    )
    assert res.status_code == 201
    assert res.data["brand"] == "Honda"
