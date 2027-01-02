from decimal import Decimal

from django.urls import reverse
from rest_framework import serializers

from .models import ShopInventoryImport, ShopInventoryItem


class ShopInventoryItemCreateSerializer(serializers.Serializer):
    sku = serializers.CharField(max_length=80)
    name = serializers.CharField(max_length=200)
    brand = serializers.CharField(required=False, allow_blank=True, max_length=80)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0"))
    quantity = serializers.IntegerField(min_value=0)
    unit = serializers.CharField(max_length=40, default="piece")


class ShopInventoryItemUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShopInventoryItem
        fields = ("name", "price", "quantity", "unit", "extra_attributes")
        extra_kwargs = {"price": {"min_value": Decimal("0")}}


class ShopInventoryItemSerializer(serializers.ModelSerializer):
    shop_name = serializers.CharField(source="shop.name", read_only=True)
    shop_id = serializers.IntegerField(source="shop.id", read_only=True)

    class Meta:
        model = ShopInventoryItem
        fields = (
            "id",
            "shop_id",
            "shop_name",
            "sku",
            "name",
            "price",
            "quantity",
            "unit",
            "extra_attributes",
            "updated_at",
            "created_at",
        )


class ShopInventoryImportSerializer(serializers.ModelSerializer):
    shop_name = serializers.CharField(source="shop.name", read_only=True)
    source_file_url = serializers.SerializerMethodField()

    class Meta:
        model = ShopInventoryImport
        fields = (
            "id",
            "shop_name",
            "original_filename",
            "source_type",
            "source_file_url",
            "status",
            "rows_total",
            "rows_imported",
            "rows_failed",
            "error_details",
            "preview_rows",
            "extraction_metadata",
            "created_at",
        )

    def get_source_file_url(self, obj):
        if not obj.source_file:
            return None
        # Not the file's own address: this one checks who is asking.
        return reverse("shop-inventory-import-file", args=[obj.pk])


class ShopInventoryImportSubmitSerializer(serializers.Serializer):
    rows = serializers.ListField(child=serializers.DictField(), required=False)
    mode = serializers.ChoiceField(choices=["replace", "add"], default="replace")
