from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db.utils import ProgrammingError

from apps.parts.models import PartShop, ShopDiscountRule, ShopOwnerProfile

User = get_user_model()


class Command(BaseCommand):
    help = "Demo shop owner linked to Velachery Spares (approved). Runs migrate if tables are missing."

    def handle(self, *args, **options):
        try:
            self._run_seed()
        except ProgrammingError as exc:
            err = str(exc).lower()
            if "does not exist" in err or "no such table" in err:
                self.stdout.write(self.style.WARNING("Shop-owner tables missing — running migrations…"))
                call_command("migrate", verbosity=1)
                self._run_seed()
            else:
                raise

    def _run_seed(self):
        shop = PartShop.active.filter(name="Velachery Spares").first()
        if not shop:
            self.stdout.write("No Velachery Spares shop — running seed_parts…")
            call_command("seed_parts")
            shop = PartShop.active.filter(name="Velachery Spares").first()
        if not shop:
            self.stderr.write(self.style.ERROR("Could not create demo shop. Run: python manage.py seed_parts"))
            return

        user, created = User.objects.get_or_create(
            email="shop@demo.com",
            defaults={
                "role": User.Role.SHOP_OWNER,
                "is_verified": True,
                "first_name": "Ravi",
                "last_name": "Stores",
                "phone": "9444010099",
            },
        )
        if created:
            user.set_password("Shop@123")
            user.save()
        else:
            user.role = User.Role.SHOP_OWNER
            user.is_verified = True
            if not user.check_password("Shop@123"):
                user.set_password("Shop@123")
            user.save()

        profile, _ = ShopOwnerProfile.objects.update_or_create(
            user=user,
            defaults={
                "shop": shop,
                "approval_status": ShopOwnerProfile.ApprovalStatus.APPROVED,
            },
        )

        ShopDiscountRule.objects.update_or_create(
            shop=shop,
            name="Regular mechanic (3+ visits)",
            mechanic=None,
            defaults={
                "min_purchase_count": 3,
                "min_total_spend": Decimal("500"),
                "discount_percent": Decimal("5"),
                "is_active": True,
            },
        )
        ShopDiscountRule.objects.update_or_create(
            shop=shop,
            name="High volume (10+ visits)",
            mechanic=None,
            defaults={
                "min_purchase_count": 10,
                "min_total_spend": Decimal("2000"),
                "discount_percent": Decimal("10"),
                "is_active": True,
            },
        )

        self.stdout.write(self.style.SUCCESS("Shop owner ready: shop@demo.com / Shop@123"))
        self.stdout.write(f"  Shop: {shop.name} (profile {profile.id}, approved)")
