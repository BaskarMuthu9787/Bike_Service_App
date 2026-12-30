import pytest
from django.contrib.auth import get_user_model

from apps.parts.models import PartCategory, PartProduct, ShopOwnerProfile
from conftest import auth_client

User = get_user_model()


def _onboard(client):
    return client.post(
        "/api/v1/parts/shop/onboard/",
        {
            "shop_name": "Phase 4 Spares",
            "address_line": "Adyar, Chennai",
            "city": "Chennai",
            "pincode": "600020",
            "phone": "9000000107",
            "latitude": "13.006000",
            "longitude": "80.257000",
        },
        format="json",
    )


@pytest.mark.django_db
def test_shop_owner_onboard_and_admin_approve(shop_owner_user, admin_user, customer):
    owner = auth_client(shop_owner_user)
    created = _onboard(owner)
    assert created.status_code == 201, created.data
    profile_id = created.data["id"]
    assert created.data["approval_status"] == "pending"

    me = owner.get("/api/v1/parts/shop/me/")
    assert me.status_code == 200
    blocked_stock = owner.get("/api/v1/parts/shop/stock/")
    assert blocked_stock.status_code == 403

    approved = auth_client(admin_user).post(
        f"/api/v1/parts/shop/owners/{profile_id}/approve/",
        {"approve": True},
        format="json",
    )
    assert approved.status_code == 200, approved.data
    profile = ShopOwnerProfile.objects.get(pk=profile_id)
    assert profile.approval_status == ShopOwnerProfile.ApprovalStatus.APPROVED

    stock = owner.get("/api/v1/parts/shop/stock/")
    assert stock.status_code == 200

    denied = auth_client(customer).get("/api/v1/parts/shop/me/")
    assert denied.status_code == 403


@pytest.mark.django_db
def test_approved_shop_stock_and_discount(shop_owner_user, admin_user, mechanic):
    owner = auth_client(shop_owner_user)
    created = _onboard(owner)
    assert created.status_code == 201, created.data
    auth_client(admin_user).post(
        f"/api/v1/parts/shop/owners/{created.data['id']}/approve/",
        {"approve": True},
        format="json",
    )

    cat = PartCategory.objects.create(name="Phase4 Oil", code="phase4_oil")
    product = PartProduct.objects.create(
        category=cat,
        name="Phase4 10W40",
        brand="Castrol",
        unit="1L",
    )
    stock = owner.post(
        "/api/v1/parts/shop/stock/",
        {"product_id": product.id, "price": "450.00", "quantity": 6},
        format="json",
    )
    assert stock.status_code == 201, stock.data
    patched = owner.patch(
        f"/api/v1/parts/shop/stock/{stock.data['id']}/",
        {"quantity": 4, "price": "430.00"},
        format="json",
    )
    assert patched.status_code == 200, patched.data
    assert patched.data["quantity"] == 4

    discount = owner.post(
        "/api/v1/parts/shop/discounts/",
        {
            "name": "Loyal mechanic",
            "mechanic": mechanic.id,
            "min_purchase_count": 1,
            "discount_percent": "5.00",
            "is_active": True,
        },
        format="json",
    )
    assert discount.status_code == 201, discount.data
    listed = owner.get("/api/v1/parts/shop/discounts/")
    assert listed.status_code == 200
    assert any(row["name"] == "Loyal mechanic" for row in listed.data)


@pytest.mark.django_db
def test_parts_categories_and_search(customer):
    client = auth_client(customer)
    cats = client.get("/api/v1/parts/categories/")
    search = client.get("/api/v1/parts/search/?q=oil&lat=13.006&lng=80.257")
    assert cats.status_code == 200
    assert search.status_code == 200


@pytest.mark.django_db
def test_shop_catalog_lookup_detail_and_inventory_template(
    shop_owner_user, admin_user, customer, mechanic
):
    owner = auth_client(shop_owner_user)
    created = _onboard(owner)
    assert created.status_code == 201, created.data
    auth_client(admin_user).post(
        f"/api/v1/parts/shop/owners/{created.data['id']}/approve/",
        {"approve": True},
        format="json",
    )
    me = owner.get("/api/v1/parts/shop/me/")
    assert me.status_code == 200
    shop_id = me.data["shop"]["id"]

    cat = PartCategory.objects.create(name="Phase4 Filter", code="phase4_filter")
    product = PartProduct.objects.create(
        category=cat,
        name="Phase4 Air Filter",
        brand="Bosch",
        unit="piece",
    )
    catalog = owner.get("/api/v1/parts/shop/products/?q=Phase4")
    assert catalog.status_code == 200
    assert any(row["id"] == product.id for row in catalog.data)

    lookup = owner.get("/api/v1/parts/shop/mechanics/?q=Phase")
    assert lookup.status_code == 200
    stats = owner.get(f"/api/v1/parts/shop/mechanics/{mechanic.id}/stats/")
    assert stats.status_code == 200
    assert "purchase_count" in stats.data

    template = owner.get("/api/v1/parts/shop/inventory/template.csv")
    assert template.status_code == 200
    assert b"sku,name,price" in template.content

    detail = auth_client(customer).get(f"/api/v1/parts/shops/{shop_id}/")
    assert detail.status_code == 200
    assert "shop" in detail.data
