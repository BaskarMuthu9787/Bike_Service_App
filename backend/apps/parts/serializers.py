from rest_framework import serializers

from .models import PartCategory, PartProduct, PartShop, ShopStock


class PartCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = PartCategory
        fields = ("id", "name", "code", "description")


class PartProductSerializer(serializers.ModelSerializer):
    category = PartCategorySerializer(read_only=True)

    class Meta:
        model = PartProduct
        fields = ("id", "name", "brand", "unit", "category", "search_tags")


class PartShopSerializer(serializers.ModelSerializer):
    class Meta:
        model = PartShop
        fields = (
            "id",
            "name",
            "address_line",
            "city",
            "pincode",
            "phone",
            "latitude",
            "longitude",
            "is_active",
        )


class ShopStockSerializer(serializers.ModelSerializer):
    product = PartProductSerializer(read_only=True)

    class Meta:
        model = ShopStock
        fields = ("id", "product", "price", "quantity", "updated_at")
