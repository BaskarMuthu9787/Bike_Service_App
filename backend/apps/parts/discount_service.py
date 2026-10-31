from decimal import Decimal

from django.db.models import Count, Sum

from .models import ShopDiscountRule, ShopSale


def mechanic_shop_stats(shop_id: int, mechanic_id: int) -> dict:
    agg = (
        ShopSale.active.filter(shop_id=shop_id, mechanic_id=mechanic_id)
        .aggregate(
            purchase_count=Count("id"),
            total_spend=Sum("total"),
        )
    )
    return {
        "purchase_count": agg["purchase_count"] or 0,
        "total_spend": Decimal(agg["total_spend"] or 0),
    }


def resolve_discount_percent(shop_id: int, mechanic_id: int | None) -> Decimal:
    if not mechanic_id:
        return Decimal("0")
    stats = mechanic_shop_stats(shop_id, mechanic_id)
    rules = ShopDiscountRule.active.filter(shop_id=shop_id, is_active=True).select_related("mechanic")
    best = Decimal("0")
    for rule in rules:
        if rule.mechanic_id and rule.mechanic_id != mechanic_id:
            continue
        if stats["purchase_count"] < rule.min_purchase_count:
            continue
        if stats["total_spend"] < rule.min_total_spend:
            continue
        if rule.discount_percent > best:
            best = rule.discount_percent
    return best.quantize(Decimal("0.01"))


def apply_mechanic_pricing(results: list[dict], mechanic_id: int | None) -> list[dict]:
    if not mechanic_id:
        return results
    out = []
    for row in results:
        base = Decimal(row["price"])
        pct = resolve_discount_percent(row["shop_id"], mechanic_id)
        if pct > 0:
            discounted = (base * (Decimal("100") - pct) / Decimal("100")).quantize(Decimal("0.01"))
        else:
            discounted = base
        row = {**row, "list_price": str(base), "discount_percent": str(pct), "price": str(discounted)}
        out.append(row)
    return out
