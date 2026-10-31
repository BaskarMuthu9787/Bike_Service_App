from django.contrib import admin

from .models import (
    PartCategory,
    PartProduct,
    PartShop,
    ShopDiscountRule,
    ShopOwnerProfile,
    ShopSale,
    ShopSaleLine,
    ShopStock,
)


@admin.register(PartCategory)
class PartCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "code", "is_deleted")
    search_fields = ("name", "code")


@admin.register(PartProduct)
class PartProductAdmin(admin.ModelAdmin):
    list_display = ("name", "brand", "category", "unit", "is_deleted")
    list_filter = ("category",)
    search_fields = ("name", "brand", "search_tags")


@admin.register(PartShop)
class PartShopAdmin(admin.ModelAdmin):
    list_display = ("name", "city", "phone", "is_active", "is_deleted")
    list_filter = ("city", "is_active")
    search_fields = ("name", "address_line")


@admin.register(ShopStock)
class ShopStockAdmin(admin.ModelAdmin):
    list_display = ("shop", "product", "price", "quantity", "updated_at")
    list_filter = ("shop",)
    search_fields = ("product__name", "shop__name")


@admin.register(ShopOwnerProfile)
class ShopOwnerProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "shop", "approval_status", "created_at")
    list_filter = ("approval_status",)


@admin.register(ShopDiscountRule)
class ShopDiscountRuleAdmin(admin.ModelAdmin):
    list_display = ("shop", "mechanic", "discount_percent", "min_purchase_count", "is_active")
    list_filter = ("shop", "is_active")


class ShopSaleLineInline(admin.TabularInline):
    model = ShopSaleLine
    extra = 0


@admin.register(ShopSale)
class ShopSaleAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "shop",
        "sale_type",
        "mechanic",
        "customer_name",
        "total",
        "payment_status",
        "payment_method",
        "created_at",
    )
    list_filter = ("shop", "sale_type", "payment_status")
    inlines = [ShopSaleLineInline]
