from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsAdminRole, IsApprovedShopOwner, IsShopOwner
from apps.mechanics.models import MechanicProfile

from .discount_service import mechanic_shop_stats, resolve_discount_percent
from .inventory_stock_sync import add_missing_stock, pull_stock_to_item
from .models import (
    PartProduct,
    PartShop,
    ShopDiscountRule,
    ShopOwnerProfile,
    ShopSale,
    ShopSaleLine,
    ShopStock,
)
from .shop_serializers import (
    MechanicLookupSerializer,
    ShopDiscountRuleSerializer,
    ShopOnboardSerializer,
    ShopOwnerProfileSerializer,
    ShopSaleCreateSerializer,
    ShopSalePaymentUpdateSerializer,
    ShopSaleSerializer,
    ShopStockWriteSerializer,
)
from .serializers import PartShopSerializer
from .shop_profile import get_shop_owner_profile, shop_tables_missing


def _profile(user):
    return get_shop_owner_profile(user)


def _shop(user):
    profile = _profile(user)
    return profile.shop if profile else None


def _shop_tables_missing_response():
    return Response(
        {
            "detail": (
                "Shop portal database tables are missing. "
                "Run: python manage.py migrate && python manage.py seed_shop_owner"
            ),
            "code": "shop_tables_missing",
        },
        status=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


class ShopMeView(APIView):
    permission_classes = [IsShopOwner]

    def get(self, request):
        if shop_tables_missing():
            return _shop_tables_missing_response()
        profile = _profile(request.user)
        if not profile:
            return Response({"detail": "Complete shop onboarding"}, status=status.HTTP_404_NOT_FOUND)
        return Response(ShopOwnerProfileSerializer(profile).data)

    def patch(self, request):
        if shop_tables_missing():
            return _shop_tables_missing_response()
        profile = _profile(request.user)
        if not profile or profile.approval_status != ShopOwnerProfile.ApprovalStatus.APPROVED:
            return Response({"detail": "Shop not approved"}, status=status.HTTP_403_FORBIDDEN)
        shop = profile.shop
        data = request.data
        for field in ("name", "address_line", "city", "pincode", "phone"):
            if field in data:
                setattr(shop, field, data[field])
        shop.save()
        return Response(ShopOwnerProfileSerializer(profile).data)


class ShopOnboardView(APIView):
    permission_classes = [IsShopOwner]

    @transaction.atomic
    def post(self, request):
        if shop_tables_missing():
            return _shop_tables_missing_response()
        if _profile(request.user):
            return Response({"detail": "Profile already exists"}, status=status.HTTP_400_BAD_REQUEST)
        ser = ShopOnboardSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        shop = PartShop.objects.create(
            name=d["shop_name"],
            address_line=d["address_line"],
            city=d["city"],
            pincode=d.get("pincode", ""),
            phone=d.get("phone", ""),
            latitude=d["latitude"],
            longitude=d["longitude"],
            is_active=True,
            created_by=request.user,
        )
        profile = ShopOwnerProfile.objects.create(
            user=request.user,
            shop=shop,
            approval_status=ShopOwnerProfile.ApprovalStatus.PENDING,
            created_by=request.user,
        )
        return Response(ShopOwnerProfileSerializer(profile).data, status=status.HTTP_201_CREATED)


class ShopStockListCreateView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        shop = _shop(request.user)
        add_missing_stock(shop, request.user)
        qs = ShopStock.active.filter(shop=shop).select_related("product", "product__category")
        return Response(ShopStockWriteSerializer(qs, many=True).data)

    def post(self, request):
        shop = _shop(request.user)
        ser = ShopStockWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        product = ser.validated_data["product"]
        stock, created = ShopStock.objects.get_or_create(
            shop=shop,
            product=product,
            defaults={
                "price": ser.validated_data["price"],
                "quantity": ser.validated_data.get("quantity", 0),
                "created_by": request.user,
            },
        )
        if not created:
            return Response({"detail": "Product already in stock — use PATCH"}, status=status.HTTP_400_BAD_REQUEST)
        return Response(ShopStockWriteSerializer(stock).data, status=status.HTTP_201_CREATED)


class ShopStockDetailView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def patch(self, request, stock_id):
        shop = _shop(request.user)
        try:
            stock = ShopStock.active.get(pk=stock_id, shop=shop)
        except ShopStock.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        changes = {k: request.data[k] for k in ("price", "quantity") if k in request.data}
        ser = ShopStockWriteSerializer(stock, data=changes, partial=True)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            stock = ser.save(updated_by=request.user)
            pull_stock_to_item(stock)
        return Response(ShopStockWriteSerializer(stock).data)


class ShopProductCatalogView(APIView):
    """Products shop owners can add to stock."""

    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        q = request.query_params.get("q", "")
        qs = PartProduct.active.select_related("category").all()
        if q:
            qs = qs.filter(Q(name__icontains=q) | Q(brand__icontains=q))
        from .serializers import PartProductSerializer

        return Response(PartProductSerializer(qs[:50], many=True).data)


class ShopDiscountRuleListCreateView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        shop = _shop(request.user)
        qs = ShopDiscountRule.active.filter(shop=shop).select_related("mechanic", "mechanic__user")
        return Response(ShopDiscountRuleSerializer(qs, many=True).data)

    def post(self, request):
        shop = _shop(request.user)
        ser = ShopDiscountRuleSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        vd = ser.validated_data
        rule = ShopDiscountRule.objects.create(
            shop=shop,
            audience=vd.get("audience", ShopDiscountRule.Audience.MECHANIC),
            mechanic=vd.get("mechanic"),
            name=vd.get("name", ""),
            min_purchase_count=vd.get("min_purchase_count", 0),
            min_total_spend=vd.get("min_total_spend", 0),
            discount_percent=vd["discount_percent"],
            is_active=vd.get("is_active", True),
            created_by=request.user,
        )
        return Response(ShopDiscountRuleSerializer(rule).data, status=status.HTTP_201_CREATED)


class ShopDiscountRuleDetailView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def patch(self, request, rule_id):
        shop = _shop(request.user)
        try:
            rule = ShopDiscountRule.active.get(pk=rule_id, shop=shop)
        except ShopDiscountRule.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        ser = ShopDiscountRuleSerializer(rule, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save(updated_by=request.user)
        return Response(ser.data)

    def delete(self, request, rule_id):
        shop = _shop(request.user)
        try:
            rule = ShopDiscountRule.active.get(pk=rule_id, shop=shop)
        except ShopDiscountRule.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        rule.soft_delete(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ShopMechanicLookupView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        qs = MechanicProfile.active.filter(
            approval_status=MechanicProfile.ApprovalStatus.APPROVED,
        ).select_related("user")
        if q:
            qs = qs.filter(
                Q(user__first_name__icontains=q)
                | Q(user__last_name__icontains=q)
                | Q(user__phone__icontains=q)
                | Q(user__email__icontains=q)
            )
        qs = qs.order_by("user__first_name", "user__last_name")
        return Response(MechanicLookupSerializer(qs[:20], many=True).data)


class ShopMechanicStatsView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request, mechanic_id):
        shop = _shop(request.user)
        try:
            MechanicProfile.active.get(pk=mechanic_id)
        except MechanicProfile.DoesNotExist:
            return Response({"detail": "Mechanic not found"}, status=status.HTTP_404_NOT_FOUND)
        stats = mechanic_shop_stats(shop.id, mechanic_id)
        discount = resolve_discount_percent(shop.id, mechanic_id)
        return Response(
            {
                **stats,
                "total_spend": f"{stats['total_spend']:.2f}",
                "unpaid": f"{stats['unpaid']:.2f}",
                "discount_percent": str(discount),
            }
        )


class ShopSaleListCreateView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def get(self, request):
        shop = _shop(request.user)
        qs = (
            ShopSale.active.filter(shop=shop)
            .select_related("mechanic", "mechanic__user")
            .prefetch_related("lines")
            .order_by("-created_at")[:100]
        )
        return Response(ShopSaleSerializer(qs, many=True).data)

    @transaction.atomic
    def post(self, request):
        shop = _shop(request.user)
        ser = ShopSaleCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        sale_type = ser.validated_data.get("sale_type", ShopSale.SaleType.MECHANIC)
        mechanic = None
        if sale_type == ShopSale.SaleType.MECHANIC:
            try:
                mechanic = MechanicProfile.active.get(pk=ser.validated_data["mechanic_id"])
            except MechanicProfile.DoesNotExist:
                return Response({"detail": "Mechanic not found"}, status=status.HTTP_404_NOT_FOUND)

        phone = ser.validated_data.get("customer_phone", "") if not mechanic else ""
        customer_name = ser.validated_data.get("customer_name", "").strip()
        if phone and not customer_name:
            from .shop_history_views import last_customer_name

            customer_name = last_customer_name(shop.id, phone)
        discount_pct = resolve_discount_percent(shop.id, mechanic.id if mechanic else None, phone)
        subtotal = Decimal("0")
        discount_total = Decimal("0")
        line_objs = []
        wanted: dict[int, int] = {}

        for line in ser.validated_data["lines"]:
            try:
                stock = ShopStock.active.select_for_update(of=("self",)).select_related("product").get(
                    shop=shop, product_id=line["product_id"]
                )
            except ShopStock.DoesNotExist:
                return Response({"detail": f"Product {line['product_id']} not in your stock"}, status=status.HTTP_400_BAD_REQUEST)
            qty = line["quantity"]
            # The same product can come on two lines, so check them together.
            wanted[stock.product_id] = wanted.get(stock.product_id, 0) + qty
            if stock.quantity < wanted[stock.product_id]:
                return Response({"detail": f"Insufficient stock for {stock.product.name}"}, status=status.HTTP_400_BAD_REQUEST)
            unit = line.get("unit_price") or stock.price
            unit = Decimal(str(unit))
            line_sub = unit * qty
            line_disc = (line_sub * discount_pct / Decimal("100")).quantize(Decimal("0.01"))
            line_total = line_sub - line_disc
            subtotal += line_sub
            discount_total += line_disc
            line_objs.append((stock, qty, unit, discount_pct, line_total))

        payment_method = (ser.validated_data.get("payment_method") or "").strip()
        payment_status = ser.validated_data.get("payment_status") or ShopSale.PaymentStatus.PENDING
        if payment_method and payment_method != ShopSale.PaymentMethod.ACCOUNT:
            payment_status = ShopSale.PaymentStatus.PAID
        elif payment_method == ShopSale.PaymentMethod.ACCOUNT:
            payment_status = ShopSale.PaymentStatus.PENDING

        sale = ShopSale.objects.create(
            shop=shop,
            sale_type=sale_type,
            mechanic=mechanic,
            customer_name="" if mechanic else customer_name,
            customer_phone=phone,
            recorded_by=request.user,
            subtotal=subtotal,
            discount_amount=discount_total,
            total=subtotal - discount_total,
            notes=ser.validated_data.get("notes", ""),
            payment_status=payment_status,
            payment_method=payment_method,
            created_by=request.user,
        )
        for stock, qty, unit, pct, line_total in line_objs:
            ShopSaleLine.objects.create(
                sale=sale,
                product=stock.product,
                quantity=qty,
                unit_price=unit,
                discount_percent=pct,
                line_total=line_total,
                created_by=request.user,
            )
        for stock in ShopStock.active.filter(shop=shop, product_id__in=wanted):
            stock.quantity -= wanted[stock.product_id]
            stock.updated_by = request.user
            stock.save(update_fields=["quantity", "updated_at", "updated_by"])
            pull_stock_to_item(stock)

        sale = ShopSale.active.prefetch_related("lines", "lines__product").get(pk=sale.pk)
        return Response(ShopSaleSerializer(sale).data, status=status.HTTP_201_CREATED)


class ShopSaleDetailView(APIView):
    permission_classes = [IsApprovedShopOwner]

    def _get_sale(self, request, sale_id):
        shop = _shop(request.user)
        try:
            return ShopSale.active.prefetch_related("lines", "lines__product").get(pk=sale_id, shop=shop)
        except ShopSale.DoesNotExist:
            return None

    def patch(self, request, sale_id):
        sale = self._get_sale(request, sale_id)
        if not sale:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        if sale.payment_status == ShopSale.PaymentStatus.CANCELLED:
            return Response({"detail": "Sale is cancelled"}, status=status.HTTP_400_BAD_REQUEST)
        ser = ShopSalePaymentUpdateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        sale.payment_method = ser.validated_data["payment_method"]
        sale.payment_status = ser.validated_data["payment_status"]
        sale.updated_by = request.user
        sale.save(update_fields=["payment_method", "payment_status", "updated_by", "updated_at"])
        return Response(ShopSaleSerializer(sale).data)

    @transaction.atomic
    def delete(self, request, sale_id):
        sale = self._get_sale(request, sale_id)
        if not sale:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        if sale.payment_status == ShopSale.PaymentStatus.CANCELLED:
            return Response({"detail": "Sale already cancelled"}, status=status.HTTP_400_BAD_REQUEST)
        shop = sale.shop
        for line in sale.lines.all():
            stock = ShopStock.active.filter(shop=shop, product_id=line.product_id).first()
            if stock:
                stock.quantity += line.quantity
                stock.updated_by = request.user
                stock.save(update_fields=["quantity", "updated_at", "updated_by"])
                pull_stock_to_item(stock)
        sale.payment_status = ShopSale.PaymentStatus.CANCELLED
        sale.updated_by = request.user
        sale.save(update_fields=["payment_status", "updated_by", "updated_at"])
        sale.soft_delete(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ShopAdminApproveView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, profile_id):
        try:
            profile = ShopOwnerProfile.active.get(pk=profile_id)
        except ShopOwnerProfile.DoesNotExist:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        approve = request.data.get("approve", True)
        if approve:
            profile.approval_status = ShopOwnerProfile.ApprovalStatus.APPROVED
            profile.rejection_reason = ""
        else:
            profile.approval_status = ShopOwnerProfile.ApprovalStatus.REJECTED
            profile.rejection_reason = request.data.get("reason", "")
        profile.save()
        return Response(ShopOwnerProfileSerializer(profile).data)
