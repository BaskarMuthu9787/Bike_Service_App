from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model

User = get_user_model()


@pytest.mark.django_db
def test_register_and_login(api_client):
    res = api_client.post(
        "/api/v1/auth/register/",
        {
            "email": "new.phase1@user.com",
            "password": "Secure@123",
            "first_name": "New",
            "last_name": "User",
            "phone": "9999999101",
        },
        format="json",
    )
    assert res.status_code == 201
    assert "access" in res.data
    assert "refresh" in res.data

    login = api_client.post(
        "/api/v1/auth/login/",
        {"email": "new.phase1@user.com", "password": "Secure@123"},
        format="json",
    )
    assert login.status_code == 200
    assert login.data["user"]["email"] == "new.phase1@user.com"


@pytest.mark.django_db
def test_login_wrong_password_fails(api_client, customer):
    res = api_client.post(
        "/api/v1/auth/login/",
        {"email": customer.email, "password": "WrongPass@1"},
        format="json",
    )
    assert res.status_code == 400


@pytest.mark.django_db
def test_me_requires_auth(api_client):
    res = api_client.get("/api/v1/auth/me/")
    assert res.status_code == 401


@pytest.mark.django_db
def test_me_returns_current_user(api_client, customer):
    api_client.force_authenticate(customer)
    res = api_client.get("/api/v1/auth/me/")
    assert res.status_code == 200
    assert res.data["email"] == customer.email
    assert res.data["role"] == "customer"


@pytest.mark.django_db
def test_token_refresh(api_client):
    register = api_client.post(
        "/api/v1/auth/register/",
        {
            "email": "refresh.phase1@user.com",
            "password": "Secure@123",
            "first_name": "Refresh",
            "phone": "9999999102",
        },
        format="json",
    )
    assert register.status_code == 201
    refresh = api_client.post(
        "/api/v1/auth/refresh/",
        {"refresh": register.data["refresh"]},
        format="json",
    )
    assert refresh.status_code == 200
    assert "access" in refresh.data


@pytest.mark.django_db
@patch("apps.accounts.services.generate_otp", return_value="123456")
def test_otp_request_and_verify(mock_otp, api_client):
    request = api_client.post(
        "/api/v1/auth/otp/request/",
        {"phone": "9876543210", "purpose": "login"},
        format="json",
    )
    assert request.status_code == 200
    assert request.data["phone"] == "9876543210"

    verify = api_client.post(
        "/api/v1/auth/otp/verify/",
        {"phone": "9876543210", "otp": "123456", "purpose": "login", "first_name": "Otp"},
        format="json",
    )
    assert verify.status_code == 200
    assert "access" in verify.data
    assert verify.data["user"]["phone"] == "9876543210"
    assert User.objects.filter(phone="9876543210").exists()


@pytest.mark.django_db
@patch("apps.accounts.services.generate_otp", return_value="123456")
def test_otp_verify_rejects_wrong_code(mock_otp, api_client):
    api_client.post(
        "/api/v1/auth/otp/request/",
        {"phone": "9876543211", "purpose": "login"},
        format="json",
    )
    verify = api_client.post(
        "/api/v1/auth/otp/verify/",
        {"phone": "9876543211", "otp": "000000", "purpose": "login"},
        format="json",
    )
    assert verify.status_code == 400
