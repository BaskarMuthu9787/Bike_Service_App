import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.mechanics.models import MechanicProfile
from apps.notifications.models import Banner
from apps.parts.models import PartCategory, PartProduct, ShopOwnerProfile
from conftest import auth_client


def _onboard(client):
    return client.post(
        "/api/v1/parts/shop/onboard/",
        {
            "shop_name": "Phase 5 Spares",
            "address_line": "Adyar, Chennai",
            "city": "Chennai",
            "pincode": "600020",
            "phone": "9000000107",
            "latitude": "13.006000",
            "longitude": "80.257000",
        },
        format="json",
    )


def _results(payload):
    if isinstance(payload, dict) and "results" in payload:
        return payload["results"]
    return payload


@pytest.mark.django_db
def test_booking_list_and_detail(booking, customer, other_customer):
    listed = auth_client(customer).get("/api/v1/bookings/")
    assert listed.status_code == 200
    rows = _results(listed.data)
    assert any(row["id"] == booking.id for row in rows)

    detail = auth_client(customer).get(f"/api/v1/bookings/{booking.id}/")
    assert detail.status_code == 200
    assert detail.data["id"] == booking.id

    stranger = auth_client(other_customer).get(f"/api/v1/bookings/{booking.id}/")
    assert stranger.status_code == 404


@pytest.mark.django_db
def test_mechanic_profile_patch_and_admin_reject(mechanic_user, admin_user):
    patched = auth_client(mechanic_user).patch(
        "/api/v1/mechanics/me/",
        {"bio": "Updated workshop bio", "upi_id": "updatedmech@upi"},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    assert patched.data["bio"] == "Updated workshop bio"
    assert patched.data["upi_id"] == "updatedmech@upi"

    profile = mechanic_user.mechanic_profile
    profile.approval_status = MechanicProfile.ApprovalStatus.PENDING
    profile.save(update_fields=["approval_status", "updated_at"])
    rejected = auth_client(admin_user).post(
        f"/api/v1/mechanics/admin/{profile.id}/approve/",
        {"approve": False, "reason": "Incomplete documents"},
        format="json",
    )
    assert rejected.status_code == 200, rejected.data
    profile.refresh_from_db()
    assert profile.approval_status == MechanicProfile.ApprovalStatus.REJECTED
    assert profile.rejection_reason == "Incomplete documents"


@pytest.mark.django_db
def test_car_nearby_search(customer, mechanic):
    nearby = auth_client(customer).get(
        "/api/v1/mechanics/nearby/?lat=13.006&lng=80.257&radius_km=10&vertical=car"
    )
    assert nearby.status_code == 200
    assert any(row["id"] == mechanic.id for row in nearby.data)


@pytest.mark.django_db
def test_shop_profile_reject_discount_and_inventory(
    shop_owner_user, admin_user, mechanic
):
    owner = auth_client(shop_owner_user)
    created = _onboard(owner)
    assert created.status_code == 201, created.data
    profile_id = created.data["id"]

    rejected = auth_client(admin_user).post(
        f"/api/v1/parts/shop/owners/{profile_id}/approve/",
        {"approve": False, "reason": "Address mismatch"},
        format="json",
    )
    assert rejected.status_code == 200, rejected.data
    profile = ShopOwnerProfile.objects.get(pk=profile_id)
    assert profile.approval_status == ShopOwnerProfile.ApprovalStatus.REJECTED

    approved = auth_client(admin_user).post(
        f"/api/v1/parts/shop/owners/{profile_id}/approve/",
        {"approve": True},
        format="json",
    )
    assert approved.status_code == 200, approved.data

    patched = owner.patch(
        "/api/v1/parts/shop/me/",
        {"name": "Phase 5 Spares", "phone": "9000000199"},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    assert patched.data["shop"]["name"] == "Phase 5 Spares"

    cat = PartCategory.objects.create(name="Phase5 Oil", code="phase5_oil")
    product = PartProduct.objects.create(
        category=cat, name="Phase5 10W40", brand="Castrol", unit="1L"
    )
    stock = owner.post(
        "/api/v1/parts/shop/stock/",
        {"product_id": product.id, "price": "450.00", "quantity": 6},
        format="json",
    )
    assert stock.status_code == 201, stock.data

    discount = owner.post(
        "/api/v1/parts/shop/discounts/",
        {
            "name": "Phase 5 rule",
            "mechanic": mechanic.id,
            "min_purchase_count": 1,
            "discount_percent": "8.00",
            "is_active": True,
        },
        format="json",
    )
    assert discount.status_code == 201, discount.data
    updated = owner.patch(
        f"/api/v1/parts/shop/discounts/{discount.data['id']}/",
        {"discount_percent": "10.00"},
        format="json",
    )
    assert updated.status_code == 200, updated.data
    deleted = owner.delete(f"/api/v1/parts/shop/discounts/{discount.data['id']}/")
    assert deleted.status_code == 204

    item = owner.post(
        "/api/v1/parts/shop/inventory/",
        {
            "sku": "P5-001",
            "name": "Phase 5 pad",
            "brand": "Bosch",
            "price": "250.00",
            "quantity": 4,
            "unit": "piece",
        },
        format="json",
    )
    assert item.status_code == 201, item.data
    inv_patch = owner.patch(
        f"/api/v1/parts/shop/inventory/{item.data['id']}/",
        {"quantity": 7, "price": "260.00"},
        format="json",
    )
    assert inv_patch.status_code == 200, inv_patch.data
    assert inv_patch.data["quantity"] == 7

    history = owner.get("/api/v1/parts/shop/inventory/imports/")
    assert history.status_code == 200

    csv_file = SimpleUploadedFile(
        "stock.csv",
        b"sku,name,price,quantity,unit,brand\nP5-CSV,Oil filter,180,3,piece,Bosch\n",
        content_type="text/csv",
    )
    uploaded = owner.post(
        "/api/v1/parts/shop/inventory/import/",
        {"file": csv_file},
        format="multipart",
    )
    assert uploaded.status_code in (200, 201), uploaded.data
    imports = auth_client(admin_user).get("/api/v1/parts/admin/inventory/imports/")
    assert imports.status_code == 200


@pytest.mark.django_db
def test_payment_history_pdf_and_banner_edit(customer, admin_user):
    pdf = auth_client(customer).get(
        "/api/v1/payments/history/report/",
        HTTP_ACCEPT="application/pdf",
    )
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")

    admin = auth_client(admin_user)
    created = admin.post(
        "/api/v1/notifications/banners/",
        {"title": "Phase 5 banner", "is_active": True},
        format="json",
    )
    assert created.status_code in (200, 201), created.data
    banner_id = created.data["id"]
    patched = admin.patch(
        f"/api/v1/notifications/banners/{banner_id}/",
        {"title": "Phase 5 banner updated", "is_active": False},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    deleted = admin.delete(f"/api/v1/notifications/banners/{banner_id}/")
    assert deleted.status_code in (200, 204)
    assert not Banner.objects.filter(pk=banner_id, is_active=True).exists()


@pytest.mark.django_db
def test_geo_requires_coordinates(customer):
    client = auth_client(customer)
    reverse = client.get("/api/v1/geo/reverse/")
    route = client.get("/api/v1/geo/route/")
    assert reverse.status_code == 400
    assert route.status_code == 400
