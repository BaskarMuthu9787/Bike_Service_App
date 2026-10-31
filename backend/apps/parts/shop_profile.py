"""Safe shop-owner profile lookup (avoids 500 when migrations are pending)."""

from django.db.utils import ProgrammingError

from .models import ShopOwnerProfile


def get_shop_owner_profile(user):
    if not user or not getattr(user, "is_authenticated", False):
        return None
    try:
        return ShopOwnerProfile.objects.filter(user_id=user.pk).select_related("shop").first()
    except ProgrammingError:
        return None


def shop_tables_missing() -> bool:
    try:
        ShopOwnerProfile.objects.exists()
        return False
    except ProgrammingError:
        return True
