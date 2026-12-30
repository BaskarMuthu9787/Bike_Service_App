import pytest

from apps.mechanics.models import MechanicProfile
from conftest import auth_client


@pytest.mark.django_db
def test_admin_kpis_require_admin(customer, admin_user):
    denied = auth_client(customer).get("/api/v1/reports/kpis/")
    assert denied.status_code == 403
    allowed = auth_client(admin_user).get("/api/v1/reports/kpis/")
    assert allowed.status_code == 200
    assert "bookings_today" in allowed.data


@pytest.mark.django_db
def test_admin_can_approve_mechanic(admin_user, mechanic_user):
    profile = mechanic_user.mechanic_profile
    profile.approval_status = MechanicProfile.ApprovalStatus.PENDING
    profile.save(update_fields=["approval_status", "updated_at"])

    client = auth_client(admin_user)
    listed = client.get("/api/v1/mechanics/admin/")
    assert listed.status_code == 200

    approved = client.post(
        f"/api/v1/mechanics/admin/{profile.id}/approve/",
        {"approve": True},
        format="json",
    )
    assert approved.status_code == 200, approved.data
    profile.refresh_from_db()
    assert profile.approval_status == MechanicProfile.ApprovalStatus.APPROVED


@pytest.mark.django_db
def test_customer_cannot_open_admin_overview(customer, admin_user):
    denied = auth_client(customer).get("/api/v1/admin/overview/")
    allowed = auth_client(admin_user).get("/api/v1/admin/overview/")
    assert denied.status_code == 403
    assert allowed.status_code == 200
    assert "recent_bookings" in allowed.data


@pytest.mark.django_db
def test_super_admin_overview_and_users(customer, super_admin_user):
    denied = auth_client(customer).get("/api/v1/reports/super-admin/overview/")
    assert denied.status_code == 403
    client = auth_client(super_admin_user)
    overview = client.get("/api/v1/reports/super-admin/overview/")
    users = client.get("/api/v1/reports/super-admin/users/")
    assert overview.status_code == 200
    assert "total_users" in overview.data
    assert users.status_code == 200
