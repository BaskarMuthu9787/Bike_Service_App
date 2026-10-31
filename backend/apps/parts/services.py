from decimal import Decimal

from django.conf import settings
from django.db.models import Q

from apps.core.geo import haversine_km

from .models import PartProduct, PartShop, ShopStock


def search_stock(
    *,
    lat: float,
    lng: float,
    radius_km: float | None = None,
    q: str = "",
    category_code: str | None = None,
    sort: str = "price",
):
    radius_km = radius_km or float(getattr(settings, "DEFAULT_SEARCH_RADIUS_KM", 10))
    q = (q or "").strip()

    shops = PartShop.active.filter(is_active=True)
    stock_qs = (
        ShopStock.active.select_related("shop", "product", "product__category")
        .filter(shop__in=shops, shop__is_active=True)
    )

    if category_code:
        stock_qs = stock_qs.filter(product__category__code=category_code)

    if q:
        stock_qs = stock_qs.filter(
            Q(product__name__icontains=q)
            | Q(product__brand__icontains=q)
            | Q(product__search_tags__icontains=q)
            | Q(product__category__name__icontains=q)
        )

    results = []
    for row in stock_qs:
        shop = row.shop
        dist = haversine_km(lat, lng, shop.latitude, shop.longitude)
        if dist > radius_km:
            continue
        results.append(
            {
                "shop_id": shop.id,
                "shop_name": shop.name,
                "shop_address": shop.address_line,
                "shop_city": shop.city,
                "shop_phone": shop.phone,
                "shop_latitude": str(shop.latitude),
                "shop_longitude": str(shop.longitude),
                "product_id": row.product.id,
                "product_name": row.product.name,
                "product_brand": row.product.brand,
                "product_unit": row.product.unit,
                "category_code": row.product.category.code,
                "category_name": row.product.category.name,
                "price": str(row.price),
                "quantity": row.quantity,
                "in_stock": row.quantity > 0,
                "distance_km": round(dist, 2),
                "last_updated": row.updated_at.isoformat() if row.updated_at else None,
            }
        )

    def sort_key(item):
        in_stock = 0 if item["in_stock"] else 1
        if sort == "distance":
            return (in_stock, item["distance_km"], Decimal(item["price"]))
        return (in_stock, Decimal(item["price"]), item["distance_km"])

    results.sort(key=sort_key)
    return results


def suggestions_for_part_descriptions(
    *,
    lat: float,
    lng: float,
    descriptions: list[tuple[str, str | None]],
    radius_km: float | None = None,
):
    """descriptions: list of (description, mechanic_unit_price as str or None)."""
    out = []
    for desc, mechanic_price in descriptions:
        offers = search_stock(lat=lat, lng=lng, radius_km=radius_km, q=desc, sort="price")
        lowest = offers[0]["price"] if offers else None
        out.append(
            {
                "description": desc,
                "mechanic_quoted_price": mechanic_price,
                "lowest_shop_price": lowest,
                "offers": offers[:10],
            }
        )
    return out
