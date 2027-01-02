from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from apps.mechanics.models import MechanicProfile
from apps.parts.discount_service import apply_mechanic_pricing, resolve_discount_percent
from apps.parts.models import (
    PartCategory,
    PartProduct,
    PartShop,
    ShopDiscountRule,
    ShopSale,
    ShopStock,
)
from apps.parts.services import search_stock

User = get_user_model()


class PartSearchTests(TestCase):
    def setUp(self):
        cat = PartCategory.objects.create(name="Engine oil", code="engine_oil")
        product = PartProduct.objects.create(
            category=cat,
            name="10W40 Mineral 1L",
            brand="Castrol",
            unit="1L",
            search_tags="engine oil,10w40",
        )
        shop_near = PartShop.objects.create(
            name="Near Shop",
            address_line="T Nagar",
            latitude=Decimal("13.0418"),
            longitude=Decimal("80.2341"),
            phone="9000000001",
            is_active=True,
        )
        shop_far = PartShop.objects.create(
            name="Far Shop",
            address_line="Outskirts",
            latitude=Decimal("12.5000"),
            longitude=Decimal("80.0000"),
            phone="9000000002",
            is_active=True,
        )
        ShopStock.objects.create(shop=shop_near, product=product, price=Decimal("320"), quantity=5)
        ShopStock.objects.create(shop=shop_far, product=product, price=Decimal("280"), quantity=3)

    def test_search_sorts_in_stock_and_price(self):
        lat, lng = 13.0418, 80.2341
        results = search_stock(lat=lat, lng=lng, radius_km=15, q="engine oil", sort="price")
        self.assertGreaterEqual(len(results), 1)
        self.assertTrue(results[0]["in_stock"])
        prices = [Decimal(r["price"]) for r in results]
        self.assertEqual(prices, sorted(prices))

    def test_search_respects_radius(self):
        lat, lng = 13.0418, 80.2341
        tight = search_stock(lat=lat, lng=lng, radius_km=1, q="Castrol", sort="price")
        wide = search_stock(lat=lat, lng=lng, radius_km=200, q="Castrol", sort="price")
        self.assertLessEqual(len(tight), len(wide))


class BookingSuggestionsAuthTests(TestCase):
    def setUp(self):
        from apps.bookings.models import Booking
        from apps.bikes.models import Bike

        self.customer = User.objects.create_user(
            email="cust@parts.test",
            password="pass",
            role="customer",
        )
        self.other = User.objects.create_user(
            email="other@parts.test",
            password="pass",
            role="customer",
        )
        self.bike = Bike.objects.create(
            owner=self.customer,
            brand="Honda",
            model="Activa",
            year=2022,
            registration_number="TN99ZZ9999",
        )
        self.booking = Booking.objects.create(
            booking_number="BSTEST001",
            customer=self.customer,
            bike=self.bike,
            service_type="general_service",
            issue_description="Test",
            status="in_service",
            address_line="T Nagar",
            city="Chennai",
            latitude=Decimal("13.0418"),
            longitude=Decimal("80.2341"),
            created_by=self.customer,
        )

    def test_customer_can_load_suggestions_endpoint(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.customer)
        res = client.get(f"/api/v1/parts/bookings/{self.booking.id}/suggestions/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["booking_id"], self.booking.id)

    def test_other_customer_forbidden(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.other)
        res = client.get(f"/api/v1/parts/bookings/{self.booking.id}/suggestions/")
        self.assertEqual(res.status_code, 404)


class MechanicDiscountTests(TestCase):
    def setUp(self):
        cat = PartCategory.objects.create(name="Brake", code="brake")
        product = PartProduct.objects.create(category=cat, name="Pads", brand="Bosch")
        self.shop = PartShop.objects.create(
            name="Discount Shop",
            address_line="Chennai",
            latitude=Decimal("13.0827"),
            longitude=Decimal("80.2707"),
            is_active=True,
        )
        ShopStock.objects.create(shop=self.shop, product=product, price=Decimal("500"), quantity=10)
        mech_user = User.objects.create_user(
            email="mech-disc@test.com",
            password="x",
            role="mechanic",
        )
        self.mech = MechanicProfile.objects.create(
            user=mech_user,
            approval_status=MechanicProfile.ApprovalStatus.APPROVED,
        )
        ShopDiscountRule.objects.create(
            shop=self.shop,
            min_purchase_count=2,
            min_total_spend=Decimal("100"),
            discount_percent=Decimal("10"),
        )

    def test_discount_after_sales(self):
        for _ in range(2):
            ShopSale.objects.create(
                shop=self.shop,
                mechanic=self.mech,
                subtotal=Decimal("100"),
                discount_amount=Decimal("0"),
                total=Decimal("100"),
                payment_status=ShopSale.PaymentStatus.PAID,
            )
        pct = resolve_discount_percent(self.shop.id, self.mech.id)
        self.assertEqual(pct, Decimal("10.00"))
        raw = search_stock(lat=13.0827, lng=80.2707, radius_km=50, q="Pads")
        priced = apply_mechanic_pricing(raw, self.mech.id)
        self.assertEqual(priced[0]["price"], "450.00")
        self.assertEqual(priced[0]["discount_percent"], "10.00")


class ShopSaleWalkInTests(TestCase):
    def setUp(self):
        from rest_framework.test import APIClient

        cat = PartCategory.objects.create(name="Oil", code="oil")
        self.product = PartProduct.objects.create(category=cat, name="Engine oil 1L", brand="Castrol")
        self.shop = PartShop.objects.create(
            name="Walk-in Shop",
            address_line="Chennai",
            latitude=Decimal("13.0827"),
            longitude=Decimal("80.2707"),
            is_active=True,
        )
        self.stock = ShopStock.objects.create(
            shop=self.shop,
            product=self.product,
            price=Decimal("400"),
            quantity=5,
        )
        self.owner = User.objects.create_user(
            email="walkin-shop@test.com",
            password="pass",
            role=User.Role.SHOP_OWNER,
        )
        from apps.parts.models import ShopOwnerProfile

        ShopOwnerProfile.objects.create(
            user=self.owner,
            shop=self.shop,
            approval_status=ShopOwnerProfile.ApprovalStatus.APPROVED,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def test_walk_in_sale_reduces_stock_without_mechanic(self):
        res = self.client.post(
            "/api/v1/parts/shop/sales/",
            {
                "sale_type": "walk_in",
                "customer_name": "Ravi",
                "customer_phone": "9876501234",
                "notes": "Cash",
                "lines": [{"product_id": self.product.id, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["sale_type"], "walk_in")
        self.assertIsNone(res.data["mechanic"])
        self.assertEqual(res.data["buyer_name"], "Ravi")
        self.assertEqual(res.data["discount_amount"], "0.00")
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.quantity, 3)

    def test_mark_sale_paid_and_void_restores_stock(self):
        mech_user = User.objects.create_user(
            email="pay-mech@test.com",
            password="pass",
            role=User.Role.MECHANIC,
        )
        from apps.mechanics.models import MechanicProfile

        mech = MechanicProfile.objects.create(
            user=mech_user,
            approval_status=MechanicProfile.ApprovalStatus.APPROVED,
        )
        create = self.client.post(
            "/api/v1/parts/shop/sales/",
            {
                "sale_type": "mechanic",
                "mechanic_id": mech.id,
                "payment_method": "account",
                "lines": [{"product_id": self.product.id, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(create.status_code, 201)
        sale_id = create.data["id"]
        self.assertEqual(create.data["payment_status"], "pending")
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.quantity, 3)

        patch = self.client.patch(
            f"/api/v1/parts/shop/sales/{sale_id}/",
            {"payment_method": "gpay"},
            format="json",
        )
        self.assertEqual(patch.status_code, 200)
        self.assertEqual(patch.data["payment_status"], "paid")
        self.assertEqual(patch.data["payment_method"], "gpay")

        void = self.client.delete(f"/api/v1/parts/shop/sales/{sale_id}/")
        self.assertEqual(void.status_code, 204)
        self.stock.refresh_from_db()
        self.assertEqual(self.stock.quantity, 5)

    def test_mechanic_sale_still_requires_mechanic_id(self):
        res = self.client.post(
            "/api/v1/parts/shop/sales/",
            {
                "sale_type": "mechanic",
                "lines": [{"product_id": self.product.id, "quantity": 1}],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 400)
