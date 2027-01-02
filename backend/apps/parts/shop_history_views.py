"""The shop owner's sales history, buyers and returning customers."""

from datetime import timedelta

from django.core.paginator import Paginator
from django.db.models import Count, Max, OuterRef, Q, Subquery, Sum
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsApprovedShopOwner

from .discount_service import PAID, PENDING, buyer_stats, clean_phone, is_mobile, resolve_discount_percent
from .models import ShopSale
from .shop_serializers import ShopSaleSerializer
from .shop_views import _shop

PAGE_SIZE = 20


def _money(value) -> str:
    return f"{value or 0:.2f}"


def _filtered_sales(shop, params):
    """Raises ValueError with a message for the owner when a filter makes no sense."""
    sales = ShopSale.active.filter(shop=shop)
    q = (params.get("q") or "").strip()
    if q:
        match = (
            Q(customer_name__icontains=q)
            | Q(mechanic__user__first_name__icontains=q)
            | Q(mechanic__user__last_name__icontains=q)
        )
        digits = clean_phone(q)
        if len(digits) >= 3:
            match |= Q(customer_phone__contains=digits) | Q(mechanic__user__phone__contains=digits)
        words = q.split()
        if len(words) > 1:
            match |= Q(mechanic__user__first_name__icontains=words[0], mechanic__user__last_name__icontains=words[-1])
        sales = sales.filter(match)
    if params.get("type") in ShopSale.SaleType.values:
        sales = sales.filter(sale_type=params["type"])
    if params.get("status") in (ShopSale.PaymentStatus.PAID, ShopSale.PaymentStatus.PENDING):
        sales = sales.filter(payment_status=params["status"])
    if (params.get("mechanic") or "").isdigit():
        sales = sales.filter(mechanic_id=int(params["mechanic"]))
    if params.get("phone"):
        sales = sales.filter(sale_type=ShopSale.SaleType.WALK_IN, customer_phone=clean_phone(params["phone"]))
    for name, lookup in (("from", "created_at__date__gte"), ("to", "created_at__date__lte")):
        if params.get(name):
            day = parse_date(params[name])
            if not day:
                raise ValueError("Choose a correct date")
            sales = sales.filter(**{lookup: day})
    return sales


class ShopSalesHistoryView(APIView):
    """Every sale, newest first, with search, filters, pages and totals for what was found."""

    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        try:
            sales = _filtered_sales(_shop(request.user), request.query_params)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        totals = sales.aggregate(
            paid=Sum("total", filter=PAID), unpaid=Sum("total", filter=PENDING), discount=Sum("discount_amount")
        )
        page = Paginator(
            sales.select_related("mechanic", "mechanic__user")
            .prefetch_related("lines", "lines__product")
            .order_by("-created_at", "-id"),
            PAGE_SIZE,
        ).get_page(request.query_params.get("page"))
        return Response(
            {
                "count": page.paginator.count,
                "page": page.number,
                "pages": page.paginator.num_pages,
                "paid_total": _money(totals["paid"]),
                "unpaid_total": _money(totals["unpaid"]),
                "discount_total": _money(totals["discount"]),
                "results": ShopSaleSerializer(page.object_list, many=True).data,
            }
        )


class ShopSalesSummaryView(APIView):
    """Overview numbers, counted over all sales. Revenue is money received."""

    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        week_ago = timezone.now() - timedelta(days=7)
        totals = ShopSale.active.filter(shop=_shop(request.user)).aggregate(
            count=Count("id"),
            week=Count("id", filter=Q(created_at__gte=week_ago)),
            paid=Sum("total", filter=PAID),
            unpaid=Sum("total", filter=PENDING),
        )
        return Response(
            {
                "sales_count": totals["count"],
                "sales_this_week": totals["week"],
                "revenue": _money(totals["paid"]),
                "unpaid": _money(totals["unpaid"]),
            }
        )


class ShopBuyersView(APIView):
    """Who buys here, best buyer first. Walk-ins without a phone number cannot be told apart."""

    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        sales = ShopSale.active.filter(shop=_shop(request.user))
        numbers = {
            "purchases": Count("id"),
            "spent": Sum("total", filter=PAID),
            "unpaid": Sum("total", filter=PENDING),
            "last_purchase": Max("created_at"),
        }
        buyers = []
        for row in (
            sales.filter(mechanic__isnull=False)
            .order_by()
            .values("mechanic_id", "mechanic__user__first_name", "mechanic__user__last_name", "mechanic__user__phone")
            .annotate(**numbers)
        ):
            name = f"{row['mechanic__user__first_name']} {row['mechanic__user__last_name']}".strip()
            buyers.append(
                {
                    "type": ShopSale.SaleType.MECHANIC,
                    "mechanic": row["mechanic_id"],
                    "name": name or "Mechanic",
                    "phone": row["mechanic__user__phone"] or "",
                    **{key: row[key] for key in numbers},
                }
            )
        walk_ins = sales.filter(sale_type=ShopSale.SaleType.WALK_IN).exclude(customer_phone="")
        latest_name = (
            walk_ins.filter(customer_phone=OuterRef("customer_phone"))
            .exclude(customer_name="")
            .order_by("-created_at")
            .values("customer_name")[:1]
        )
        for row in (
            walk_ins.order_by().values("customer_phone").annotate(latest_name=Subquery(latest_name), **numbers)
        ):
            buyers.append(
                {
                    "type": ShopSale.SaleType.WALK_IN,
                    "mechanic": None,
                    "name": row["latest_name"] or "Customer",
                    "phone": row["customer_phone"],
                    **{key: row[key] for key in numbers},
                }
            )
        buyers.sort(key=lambda b: (b["spent"] or 0, b["purchases"]), reverse=True)
        for buyer in buyers:
            buyer["spent"], buyer["unpaid"] = _money(buyer["spent"]), _money(buyer["unpaid"])
        return Response(buyers[:200])


class ShopCustomerLookupView(APIView):
    """Is this phone number a returning walk-in customer, and what offer has he earned?"""

    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        phone = clean_phone(request.query_params.get("phone"))
        if not is_mobile(phone):
            return Response({"detail": "Enter a 10-digit mobile number"}, status=status.HTTP_400_BAD_REQUEST)
        shop = _shop(request.user)
        stats = buyer_stats(shop.id, phone=phone)
        return Response(
            {
                "phone": phone,
                "returning": stats["last_purchase"] is not None,
                "name": last_customer_name(shop.id, phone),
                "purchase_count": stats["purchase_count"],
                "total_spend": _money(stats["total_spend"]),
                "unpaid": _money(stats["unpaid"]),
                "last_purchase": stats["last_purchase"],
                "discount_percent": str(resolve_discount_percent(shop.id, phone=phone)),
            }
        )


def last_customer_name(shop_id: int, phone: str) -> str:
    return (
        ShopSale.active.filter(shop_id=shop_id, sale_type=ShopSale.SaleType.WALK_IN, customer_phone=phone)
        .exclude(customer_name="")
        .order_by("-created_at")
        .values_list("customer_name", flat=True)
        .first()
        or ""
    )
