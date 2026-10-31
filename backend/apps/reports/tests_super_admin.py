from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

User = get_user_model()


class SuperAdminApiTests(APITestCase):
    def setUp(self):
        self.super_admin = User.objects.create_user(
            email="sa@test.com",
            password="pass",
            role=User.Role.SUPER_ADMIN,
            is_verified=True,
        )
        self.customer = User.objects.create_user(
            email="cust@test.com",
            password="pass",
            role=User.Role.CUSTOMER,
        )

    def test_overview_requires_super_admin(self):
        self.client.force_authenticate(self.customer)
        r = self.client.get("/api/v1/reports/super-admin/overview/")
        self.assertEqual(r.status_code, 403)

        self.client.force_authenticate(self.super_admin)
        r = self.client.get("/api/v1/reports/super-admin/overview/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("total_users", r.data)
