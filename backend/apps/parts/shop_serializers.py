from decimal import Decimal

from rest_framework import serializers

from apps.mechanics.models import MechanicProfile

from .discount_service import clean_phone, is_mobile
from .models import (
    PartProduct,
    PartShop,
    ShopDiscountRule,
    ShopOwnerProfile,
    ShopSale,
    ShopSaleLine,
    ShopStock,
)
from .serializers import PartProductSerializer, PartShopSerializer, ShopStockSerializer


class ShopOwnerProfileSerializer(serializers.ModelSerializer):
    shop = PartShopSerializer(read_only=True)
    user_name = serializers.CharField(source="user.full_name", read_only=True)

    class Meta:
        model = ShopOwnerProfile
        fields = (
            "id",
            "approval_status",
            "rejection_reason",
            "shop",
            "user_name",
        )


class ShopOnboardSerializer(serializers.Serializer):
    shop_name = serializers.CharField(max_length=120)
    address_line = serializers.CharField(max_length=255)
    city = serializers.CharField(max_length=100, default="Chennai")
    pincode = serializers.CharField(max_length=10, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6)


class ShopStockWriteSerializer(serializers.ModelSerializer):
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=PartProduct.active.all(),
        source="product",
        write_only=True,
    )
    product = PartProductSerializer(read_only=True)
    sku = serializers.SerializerMethodField()

    class Meta:
        model = ShopStock
        fields = ("id", "product_id", "product", "sku", "price", "quantity", "updated_at")
        read_only_fields = ("id", "updated_at", "product", "sku")
        extra_kwargs = {"price": {"min_value": Decimal("0")}}

    def get_sku(self, obj) -> str:
        tags = obj.product.search_tags or ""
        for part in tags.split(","):
            part = part.strip()
            if part.startswith("sku:"):
                return part[4:]
        return ""


class ShopDiscountRuleSerializer(serializers.ModelSerializer):
    mechanic_name = serializers.SerializerMethodField()
    mechanic = serializers.PrimaryKeyRelatedField(
        queryset=MechanicProfile.active.all(),
        allow_null=True,
        required=False,
    )

    class Meta:
        model = ShopDiscountRule
        fields = (
            "id",
            "name",
            "audience",
            "mechanic",
            "mechanic_name",
            "min_purchase_count",
            "min_total_spend",
            "discount_percent",
            "is_active",
        )
        extra_kwargs = {
            "discount_percent": {"min_value": Decimal("0.01"), "max_value": Decimal("100")},
            "min_total_spend": {"min_value": Decimal("0")},
        }

    def validate(self, attrs):
        audience = attrs.get("audience", getattr(self.instance, "audience", ShopDiscountRule.Audience.MECHANIC))
        mechanic = attrs.get("mechanic", getattr(self.instance, "mechanic", None))
        if mechanic and audience != ShopDiscountRule.Audience.MECHANIC:
            raise serializers.ValidationError({"mechanic": "A rule for one mechanic must be for mechanics only."})
        return attrs

    def get_mechanic_name(self, obj):
        if not obj.mechanic_id:
            return None
        return obj.mechanic.user.full_name


class ShopSaleLineWriteSerializer(serializers.Serializer):
    product_id = serializers.IntegerField()
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, min_value=Decimal("0")
    )


class ShopSaleCreateSerializer(serializers.Serializer):
    sale_type = serializers.ChoiceField(choices=["mechanic", "walk_in"], default="mechanic")
    mechanic_id = serializers.IntegerField(required=False, allow_null=True)
    customer_name = serializers.CharField(required=False, allow_blank=True, max_length=120)
    customer_phone = serializers.CharField(required=False, allow_blank=True, max_length=20)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=255)
    payment_status = serializers.ChoiceField(
        choices=["pending", "paid"],
        required=False,
    )
    payment_method = serializers.ChoiceField(
        choices=["cash", "gpay", "phonepe", "paytm", "card", "account"],
        required=False,
        allow_blank=True,
    )
    lines = ShopSaleLineWriteSerializer(many=True)

    def validate_customer_phone(self, value):
        phone = clean_phone(value)
        if value.strip() and not is_mobile(phone):
            raise serializers.ValidationError("Enter a 10-digit mobile number, or leave it empty.")
        return phone

    def validate(self, attrs):
        sale_type = attrs.get("sale_type", "mechanic")
        mechanic_id = attrs.get("mechanic_id")
        if sale_type == "mechanic":
            if not mechanic_id:
                raise serializers.ValidationError({"mechanic_id": "Required for mechanic sales."})
        elif sale_type == "walk_in":
            if mechanic_id:
                raise serializers.ValidationError({"mechanic_id": "Must not be set for walk-in sales."})
        if not attrs.get("lines"):
            raise serializers.ValidationError({"lines": "At least one product line is required."})
        method = (attrs.get("payment_method") or "").strip()
        status = attrs.get("payment_status")
        if status == "paid" and not method:
            raise serializers.ValidationError(
                {"payment_method": "Required when payment status is paid."}
            )
        if method and method != "account" and not status:
            attrs["payment_status"] = "paid"
        if method == "account" and not status:
            attrs["payment_status"] = "pending"
        return attrs


class ShopSalePaymentUpdateSerializer(serializers.Serializer):
    payment_method = serializers.ChoiceField(
        choices=["cash", "gpay", "phonepe", "paytm", "card", "account"],
    )
    payment_status = serializers.ChoiceField(
        choices=["pending", "paid"],
        required=False,
    )

    def validate(self, attrs):
        method = attrs["payment_method"]
        status = attrs.get("payment_status")
        if method == "account":
            attrs["payment_status"] = "pending"
        elif not status:
            attrs["payment_status"] = "paid"
        elif status == "paid" and method == "account":
            raise serializers.ValidationError(
                {"payment_method": "On account cannot be marked as paid without a different method."}
            )
        return attrs


class ShopSaleLineSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)

    class Meta:
        model = ShopSaleLine
        fields = ("id", "product", "product_name", "quantity", "unit_price", "discount_percent", "line_total")


class ShopSaleSerializer(serializers.ModelSerializer):
    lines = ShopSaleLineSerializer(many=True, read_only=True)
    mechanic_name = serializers.SerializerMethodField()
    buyer_name = serializers.SerializerMethodField()

    class Meta:
        model = ShopSale
        fields = (
            "id",
            "sale_type",
            "mechanic",
            "mechanic_name",
            "buyer_name",
            "customer_name",
            "customer_phone",
            "subtotal",
            "discount_amount",
            "total",
            "notes",
            "payment_status",
            "payment_method",
            "created_at",
            "lines",
        )

    def get_mechanic_name(self, obj):
        if not obj.mechanic_id:
            return None
        return obj.mechanic.user.full_name

    def get_buyer_name(self, obj):
        if obj.sale_type == ShopSale.SaleType.WALK_IN:
            if obj.customer_name:
                return obj.customer_name
            return "Walk-in customer"
        if obj.mechanic_id:
            return obj.mechanic.user.full_name
        return "Unknown"


class MechanicLookupSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    phone = serializers.CharField(source="user.phone", read_only=True)

    class Meta:
        model = MechanicProfile
        fields = ("id", "full_name", "phone", "jobs_completed", "rating_avg")
