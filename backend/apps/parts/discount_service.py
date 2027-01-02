import re
from decimal import Decimal

from django.db.models import Count, Max, Q, Sum

from .models import ShopDiscountRule, ShopSale

PAID = Q(payment_status=ShopSale.PaymentStatus.PAID)
PENDING = Q(payment_status=ShopSale.PaymentStatus.PENDING)


def clean_phone(value) -> str:
    """The 10-digit mobile number, so +91 98765 01234 and 9876501234 are one customer."""
    digits = re.sub(r"\D", "", str(value or ""))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def is_mobile(phone: str) -> bool:
    return bool(re.fullmatch(r"[6-9]\d{9}", phone))


def buyer_stats(shop_id: int, *, mechanic_id: int | None = None, phone: str = "") -> dict:
    """What this buyer paid for at this shop. Unpaid sales are counted apart."""
    if mechanic_id:
        sales = ShopSale.active.filter(shop_id=shop_id, mechanic_id=mechanic_id)
    elif phone:
        sales = ShopSale.active.filter(
            shop_id=shop_id, sale_type=ShopSale.SaleType.WALK_IN, customer_phone=phone
        )
    else:
        sales = ShopSale.objects.none()
    agg = sales.aggregate(
        purchase_count=Count("id", filter=PAID),
        total_spend=Sum("total", filter=PAID),
        unpaid=Sum("total", filter=PENDING),
        last_purchase=Max("created_at"),
    )
    return {
        "purchase_count": agg["purchase_count"] or 0,
        "total_spend": Decimal(agg["total_spend"] or 0),
        "unpaid": Decimal(agg["unpaid"] or 0),
        "last_purchase": agg["last_purchase"],
    }


def mechanic_shop_stats(shop_id: int, mechanic_id: int) -> dict:
    return buyer_stats(shop_id, mechanic_id=mechanic_id)


def resolve_discount_percent(shop_id: int, mechanic_id: int | None = None, phone: str = "") -> Decimal:
    """The best offer this buyer has earned. A walk-in without a phone number cannot be recognised."""
    best = Decimal("0.00")
    if not mechanic_id and not phone:
        return best
    audience = ShopDiscountRule.Audience.MECHANIC if mechanic_id else ShopDiscountRule.Audience.CUSTOMER
    stats = buyer_stats(shop_id, mechanic_id=mechanic_id, phone=phone)
    rules = ShopDiscountRule.active.filter(
        shop_id=shop_id, is_active=True, audience__in=[audience, ShopDiscountRule.Audience.ALL]
    )
    for rule in rules:
        if rule.mechanic_id and rule.mechanic_id != mechanic_id:
            continue
        if stats["purchase_count"] < rule.min_purchase_count or stats["total_spend"] < rule.min_total_spend:
            continue
        best = max(best, rule.discount_percent)
    return min(best, Decimal("100")).quantize(Decimal("0.01"))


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
