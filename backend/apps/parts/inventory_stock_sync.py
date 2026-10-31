"""Sync shop-private SKU lines (ShopInventoryItem) into catalog-linked stock (PartProduct + ShopStock)."""

from apps.parts.models import PartCategory, PartProduct, PartShop, ShopInventoryItem, ShopStock


def _general_import_category() -> PartCategory:
    cat, _ = PartCategory.objects.get_or_create(
        code="shop_import",
        defaults={"name": "Shop import", "description": "SKUs uploaded by shop owners"},
    )
    return cat


def _sku_tag(sku: str) -> str:
    return f"sku:{sku.strip()}"


def _find_product_by_sku(sku: str) -> PartProduct | None:
    token = _sku_tag(sku)
    return PartProduct.objects.filter(search_tags__icontains=token).first()


def sync_inventory_row_to_catalog_stock(
    shop: PartShop,
    sku: str,
    name: str,
    price,
    quantity: int,
    unit: str,
    user,
    extra_attributes: dict | None = None,
) -> ShopStock:
    """Create or update PartProduct + ShopStock for one inventory SKU line."""
    extra = extra_attributes or {}
    brand = str(extra.get("brand") or "").strip() or "Shop"
    token = _sku_tag(sku)

    product = _find_product_by_sku(sku)
    if not product:
        product = PartProduct.objects.create(
            category=_general_import_category(),
            name=name[:200],
            brand=brand[:80],
            unit=unit[:40],
            search_tags=f"{token},{name.lower()},{sku.lower()}",
            created_by=user,
            updated_by=user,
        )
    else:
        product.name = name[:200]
        product.unit = unit[:40]
        if brand and brand != "Shop":
            product.brand = brand[:80]
        if token not in (product.search_tags or ""):
            product.search_tags = f"{token},{product.search_tags or ''}".strip(",")
        product.is_deleted = False
        product.deleted_at = None
        product.updated_by = user
        product.save()

    stock, created = ShopStock.objects.get_or_create(
        shop=shop,
        product=product,
        defaults={
            "price": price,
            "quantity": quantity,
            "created_by": user,
            "updated_by": user,
        },
    )
    if not created:
        stock.price = price
        stock.quantity = quantity
        stock.is_deleted = False
        stock.deleted_at = None
        stock.updated_by = user
        stock.save()
    return stock


def sync_shop_inventory_to_catalog_stock(shop: PartShop, user) -> int:
    """Backfill catalog-linked stock from all active inventory SKUs for a shop."""
    count = 0
    for item in ShopInventoryItem.active.filter(shop=shop):
        sync_inventory_row_to_catalog_stock(
            shop,
            item.sku,
            item.name,
            item.price,
            item.quantity,
            item.unit,
            user,
            item.extra_attributes,
        )
        count += 1
    return count
