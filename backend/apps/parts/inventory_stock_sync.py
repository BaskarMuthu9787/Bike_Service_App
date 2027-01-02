"""Keep a shop's SKU lines (ShopInventoryItem) and its sellable stock (ShopStock) the same.

Both hold a price and a quantity. Every change goes through this file, so a sale, an edit and an
import always leave the two with the same numbers.
"""

from django.db.models import Q
from django.utils import timezone

from apps.parts.models import PartCategory, PartProduct, PartShop, ShopInventoryItem, ShopStock


def _general_import_category() -> PartCategory:
    cat, _ = PartCategory.objects.get_or_create(
        code="shop_import",
        defaults={"name": "Shop import", "description": "SKUs uploaded by shop owners"},
    )
    return cat


def push_item_to_stock(item: ShopInventoryItem, user) -> ShopStock:
    """The SKU line was added or edited: copy it to the product and the stock that sales use."""
    brand = str((item.extra_attributes or {}).get("brand") or "").strip()
    product = item.product
    if product is None:
        # One product per shop: two shops may use the same SKU for different things.
        product = PartProduct.objects.create(
            category=_general_import_category(),
            name=item.name,
            brand=(brand or "Shop")[:80],
            unit=item.unit,
            search_tags=f"sku:{item.sku},{item.name.lower()}"[:255],
            created_by=user,
            updated_by=user,
        )
        item.product = product
        item.save(update_fields=["product", "updated_at"])
    else:
        product.name = item.name
        product.unit = item.unit
        if brand:
            product.brand = brand[:80]
        product.is_deleted = False
        product.deleted_at = None
        product.updated_by = user
        product.save()

    stock, _ = ShopStock.objects.update_or_create(
        shop=item.shop,
        product=product,
        defaults={
            "price": item.price,
            "quantity": item.quantity,
            "is_deleted": False,
            "deleted_at": None,
            "updated_by": user,
        },
        create_defaults={
            "price": item.price,
            "quantity": item.quantity,
            "created_by": user,
            "updated_by": user,
        },
    )
    return stock


def pull_stock_to_item(stock: ShopStock) -> None:
    """The stock was sold, returned or edited: copy its numbers back to the SKU line."""
    ShopInventoryItem.objects.filter(shop_id=stock.shop_id, product_id=stock.product_id).update(
        price=stock.price, quantity=stock.quantity, updated_at=timezone.now()
    )


def add_missing_stock(shop: PartShop, user) -> None:
    """SKU lines saved before they had a stock row. Lines that have one are left alone."""
    stocked = ShopStock.active.filter(shop=shop).values("product_id")
    missing = Q(product__isnull=True) | ~Q(product_id__in=stocked)
    for item in ShopInventoryItem.active.filter(missing, shop=shop):
        push_item_to_stock(item, user)
