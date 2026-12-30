import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.notifications.models import Banner
from conftest import auth_client


@pytest.mark.django_db
def test_admin_analytics_csv_and_gst(admin_user, customer):
    admin = auth_client(admin_user)
    analytics = admin.get("/api/v1/reports/analytics/?days=7")
    csv_export = admin.get("/api/v1/reports/export/bookings.csv")
    gst = admin.get("/api/v1/admin/config/")
    assert analytics.status_code == 200
    assert "bookings_by_day" in analytics.data
    assert csv_export.status_code == 200
    assert b"booking_number" in csv_export.content
    assert gst.status_code == 200
    assert "gst_percent" in gst.data

    denied = auth_client(customer).get("/api/v1/reports/analytics/")
    assert denied.status_code == 403


@pytest.mark.django_db
def test_admin_banners_and_user_list(admin_user, customer):
    admin = auth_client(admin_user)
    created = admin.post(
        "/api/v1/notifications/banners/",
        {"title": "Phase 4 banner", "is_active": True},
        format="json",
    )
    assert created.status_code in (200, 201), created.data
    public = auth_client(customer).get("/api/v1/notifications/banners/")
    assert public.status_code == 200
    users = admin.get("/api/v1/auth/users/")
    assert users.status_code == 200
    denied = auth_client(customer).get("/api/v1/auth/users/")
    assert denied.status_code == 403
    assert Banner.objects.filter(title="Phase 4 banner").exists()


@pytest.mark.django_db
def test_super_admin_activity_shops_bookings(super_admin_user, customer):
    client = auth_client(super_admin_user)
    activity = client.get("/api/v1/reports/super-admin/activity/")
    shops = client.get("/api/v1/reports/super-admin/shops/")
    bookings = client.get("/api/v1/reports/super-admin/bookings/")
    assert activity.status_code == 200
    assert shops.status_code == 200
    assert bookings.status_code == 200
    denied = auth_client(customer).get("/api/v1/reports/super-admin/shops/")
    assert denied.status_code == 403


@pytest.mark.django_db
def test_health_profile_and_categories(api_client, customer):
    health = api_client.get("/api/v1/health/")
    assert health.status_code == 200
    assert health.data["status"] == "ok"

    client = auth_client(customer)
    patched = client.patch("/api/v1/auth/me/", {"city": "Chennai"}, format="json")
    assert patched.status_code == 200
    assert patched.data["city"] == "Chennai"

    vertical = client.patch("/api/v1/auth/me/", {"preferred_vertical": "car"}, format="json")
    assert vertical.status_code == 200
    assert vertical.data["preferred_vertical"] == "car"

    cats = api_client.get("/api/v1/mechanics/categories/")
    assert cats.status_code == 200
