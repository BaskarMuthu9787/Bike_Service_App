from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.parts.inventory_document_extract import detect_source_type
from apps.parts.models import PartShop, ShopInventoryItem, ShopOwnerProfile, ShopStock

User = get_user_model()

CSV_SAMPLE = (
    "sku,name,price,quantity,unit,brand\n"
    "SKU-1,Brake pad,100.50,10,piece,ABC\n"
    "SKU-2,Oil 1L,320,5,1L,Castrol\n"
).encode("utf-8")


class ShopInventoryImportTests(APITestCase):
    def setUp(self):
        self.shop = PartShop.objects.create(
            name="Test Spares",
            address_line="1 Test St",
            latitude=Decimal("13.08"),
            longitude=Decimal("80.27"),
        )
        self.owner = User.objects.create_user(
            email="owner@test.com",
            password="pass",
            role=User.Role.SHOP_OWNER,
        )
        ShopOwnerProfile.objects.create(
            user=self.owner,
            shop=self.shop,
            approval_status=ShopOwnerProfile.ApprovalStatus.APPROVED,
        )
        self.other = User.objects.create_user(
            email="other@test.com",
            password="pass",
            role=User.Role.SHOP_OWNER,
        )
        other_shop = PartShop.objects.create(
            name="Other",
            address_line="2 St",
            latitude=Decimal("13.09"),
            longitude=Decimal("80.28"),
        )
        ShopOwnerProfile.objects.create(
            user=self.other,
            shop=other_shop,
            approval_status=ShopOwnerProfile.ApprovalStatus.APPROVED,
        )

    def test_manual_inventory_upsert_by_sku(self):
        self.client.force_authenticate(self.owner)
        payload = {
            "sku": "MAN-001",
            "name": "Manual brake pad",
            "brand": "Bosch",
            "price": "250.00",
            "quantity": 5,
            "unit": "piece",
        }
        r1 = self.client.post("/api/v1/parts/shop/inventory/", payload, format="json")
        self.assertEqual(r1.status_code, 201, r1.data)
        self.assertTrue(r1.data.get("created"))
        self.assertEqual(ShopInventoryItem.active.filter(shop=self.shop).count(), 1)
        self.assertEqual(ShopStock.active.filter(shop=self.shop).count(), 1)

        payload["quantity"] = 12
        payload["price"] = "275.00"
        r2 = self.client.post("/api/v1/parts/shop/inventory/", payload, format="json")
        self.assertEqual(r2.status_code, 200, r2.data)
        self.assertFalse(r2.data.get("created"))
        self.assertEqual(ShopInventoryItem.active.filter(shop=self.shop).count(), 1)
        item = ShopInventoryItem.active.get(shop=self.shop, sku="MAN-001")
        self.assertEqual(item.quantity, 12)
        self.assertEqual(str(item.price), "275.00")

    def test_import_creates_shop_scoped_rows(self):
        self.client.force_authenticate(self.owner)
        file = SimpleUploadedFile("stock.csv", CSV_SAMPLE, content_type="text/csv")
        r = self.client.post(
            "/api/v1/parts/shop/inventory/import/",
            {"file": file},
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["status"], "pending_review")
        self.assertEqual(len(r.data["preview_rows"]), 2)
        self.assertEqual(ShopInventoryItem.active.filter(shop=self.shop).count(), 0)

        submit = self.client.post(
            f"/api/v1/parts/shop/inventory/import/{r.data['id']}/submit/",
            {"rows": r.data["preview_rows"]},
            format="json",
        )
        self.assertEqual(submit.status_code, 200)
        self.assertEqual(ShopInventoryItem.active.filter(shop=self.shop).count(), 2)
        self.assertEqual(ShopStock.active.filter(shop=self.shop).count(), 2)

        self.client.force_authenticate(self.other)
        r2 = self.client.get("/api/v1/parts/shop/inventory/")
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(r2.data), 0)

    def test_admin_sees_all_inventory(self):
        self.client.force_authenticate(self.owner)
        up = self.client.post(
            "/api/v1/parts/shop/inventory/import/",
            {"file": SimpleUploadedFile("stock.csv", CSV_SAMPLE, content_type="text/csv")},
            format="multipart",
        )
        self.client.post(
            f"/api/v1/parts/shop/inventory/import/{up.data['id']}/submit/",
            format="json",
        )
        admin = User.objects.create_user(
            email="admin@test.com",
            password="pass",
            role=User.Role.ADMIN,
        )
        self.client.force_authenticate(admin)
        r = self.client.get("/api/v1/parts/admin/inventory/")
        self.assertEqual(r.status_code, 200)
        self.assertGreaterEqual(len(r.data), 2)

    def test_submit_twice_returns_success(self):
        self.client.force_authenticate(self.owner)
        up = self.client.post(
            "/api/v1/parts/shop/inventory/import/",
            {"file": SimpleUploadedFile("stock.csv", CSV_SAMPLE, content_type="text/csv")},
            format="multipart",
        )
        import_id = up.data["id"]
        first = self.client.post(
            f"/api/v1/parts/shop/inventory/import/{import_id}/submit/",
            {"rows": up.data["preview_rows"]},
            format="json",
        )
        self.assertEqual(first.status_code, 200)
        second = self.client.post(
            f"/api/v1/parts/shop/inventory/import/{import_id}/submit/",
            {"rows": up.data["preview_rows"]},
            format="json",
        )
        self.assertEqual(second.status_code, 200, second.data)

    def test_detect_source_type(self):
        self.assertEqual(detect_source_type("stock.csv"), "csv")
        self.assertEqual(detect_source_type("stock.xlsx"), "xlsx")
        self.assertEqual(detect_source_type("list.pdf"), "pdf")
        self.assertEqual(detect_source_type("photo.JPG"), "image")
        with self.assertRaises(ValueError):
            detect_source_type("notes.txt")

    @override_settings(CELERY_TASK_ALWAYS_EAGER=True)
    @patch("apps.parts.inventory_extraction.extract_inventory_rows")
    def test_pdf_upload_extracts_to_pending_review(self, mock_extract):
        mock_extract.return_value = (
            [
                {
                    "sku": "PDF-1",
                    "name": "From PDF",
                    "price": Decimal("99.00"),
                    "quantity": 3,
                    "unit": "piece",
                    "extra_attributes": {},
                    "confidence": 0.85,
                }
            ],
            {"engine": "pdfplumber", "pages": 1},
        )
        self.client.force_authenticate(self.owner)
        file = SimpleUploadedFile("catalog.pdf", b"%PDF-1.4 fake", content_type="application/pdf")
        r = self.client.post(
            "/api/v1/parts/shop/inventory/import/",
            {"file": file},
            format="multipart",
        )
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["source_type"], "pdf")
        self.assertEqual(r.data["status"], "pending_review")
        self.assertEqual(len(r.data["preview_rows"]), 1)
        self.assertEqual(r.data["preview_rows"][0]["confidence"], 0.85)

        detail = self.client.get(f"/api/v1/parts/shop/inventory/import/{r.data['id']}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["status"], "pending_review")
