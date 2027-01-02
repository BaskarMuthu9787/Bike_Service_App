from django.urls import path

from .shop_views import (
    ShopAdminApproveView,
    ShopDiscountRuleDetailView,
    ShopDiscountRuleListCreateView,
    ShopMechanicLookupView,
    ShopMechanicStatsView,
    ShopMeView,
    ShopOnboardView,
    ShopProductCatalogView,
    ShopSaleDetailView,
    ShopSaleListCreateView,
    ShopStockDetailView,
    ShopStockListCreateView,
)
from .shop_history_views import (
    ShopBuyersView,
    ShopCustomerLookupView,
    ShopSalesHistoryView,
    ShopSalesSummaryView,
)
from .inventory_views import (
    PlatformShopInventoryImportsView,
    PlatformShopInventoryView,
    ShopInventoryDetailView,
    ShopInventoryImportDetailView,
    ShopInventoryImportColumnsView,
    ShopInventoryImportFileView,
    ShopInventoryImportHistoryView,
    ShopInventoryImportSubmitView,
    ShopInventoryImportView,
    ShopInventoryListView,
    ShopInventoryTemplateView,
)
from .views import (
    BookingPartSuggestionsView,
    PartCategoryListView,
    PartSearchView,
    PartShopDetailView,
)

urlpatterns = [
    path("categories/", PartCategoryListView.as_view(), name="parts-categories"),
    path("search/", PartSearchView.as_view(), name="parts-search"),
    path("shops/<int:shop_id>/", PartShopDetailView.as_view(), name="parts-shop-detail"),
    path(
        "bookings/<int:booking_id>/suggestions/",
        BookingPartSuggestionsView.as_view(),
        name="parts-booking-suggestions",
    ),
    path("shop/me/", ShopMeView.as_view(), name="shop-me"),
    path("shop/onboard/", ShopOnboardView.as_view(), name="shop-onboard"),
    path("shop/stock/", ShopStockListCreateView.as_view(), name="shop-stock"),
    path("shop/stock/<int:stock_id>/", ShopStockDetailView.as_view(), name="shop-stock-detail"),
    path("shop/products/", ShopProductCatalogView.as_view(), name="shop-products"),
    path("shop/discounts/", ShopDiscountRuleListCreateView.as_view(), name="shop-discounts"),
    path("shop/discounts/<int:rule_id>/", ShopDiscountRuleDetailView.as_view(), name="shop-discount-detail"),
    path("shop/mechanics/", ShopMechanicLookupView.as_view(), name="shop-mechanic-lookup"),
    path("shop/mechanics/<int:mechanic_id>/stats/", ShopMechanicStatsView.as_view(), name="shop-mechanic-stats"),
    path("shop/sales/", ShopSaleListCreateView.as_view(), name="shop-sales"),
    path("shop/sales/history/", ShopSalesHistoryView.as_view(), name="shop-sales-history"),
    path("shop/sales/summary/", ShopSalesSummaryView.as_view(), name="shop-sales-summary"),
    path("shop/buyers/", ShopBuyersView.as_view(), name="shop-buyers"),
    path("shop/customers/lookup/", ShopCustomerLookupView.as_view(), name="shop-customer-lookup"),
    path("shop/sales/<int:sale_id>/", ShopSaleDetailView.as_view(), name="shop-sale-detail"),
    path("shop/owners/<int:profile_id>/approve/", ShopAdminApproveView.as_view(), name="shop-owner-approve"),
    path("shop/inventory/", ShopInventoryListView.as_view(), name="shop-inventory"),
    path("shop/inventory/<int:item_id>/", ShopInventoryDetailView.as_view(), name="shop-inventory-detail"),
    path("shop/inventory/import/", ShopInventoryImportView.as_view(), name="shop-inventory-import"),
    path(
        "shop/inventory/import/<int:import_id>/",
        ShopInventoryImportDetailView.as_view(),
        name="shop-inventory-import-detail",
    ),
    path(
        "shop/inventory/import/<int:import_id>/submit/",
        ShopInventoryImportSubmitView.as_view(),
        name="shop-inventory-import-submit",
    ),
    path(
        "shop/inventory/import/<int:import_id>/columns/",
        ShopInventoryImportColumnsView.as_view(),
        name="shop-inventory-import-columns",
    ),
    path(
        "shop/inventory/import/<int:import_id>/file/",
        ShopInventoryImportFileView.as_view(),
        name="shop-inventory-import-file",
    ),
    path("shop/inventory/imports/", ShopInventoryImportHistoryView.as_view(), name="shop-inventory-imports"),
    path(
        "shop/inventory/template.csv",
        ShopInventoryTemplateView.as_view(),
        name="shop-inventory-template",
    ),
    path("admin/inventory/", PlatformShopInventoryView.as_view(), name="platform-shop-inventory"),
    path(
        "admin/inventory/imports/",
        PlatformShopInventoryImportsView.as_view(),
        name="platform-shop-inventory-imports",
    ),
]
