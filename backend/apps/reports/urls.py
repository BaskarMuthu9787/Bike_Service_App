from django.urls import path

from .super_admin_views import (
    SuperAdminActivityView,
    SuperAdminBookingsView,
    SuperAdminOverviewView,
    SuperAdminShopsView,
    SuperAdminUsersView,
)
from .views import AnalyticsView, DashboardKPIView, ExportBookingsCSVView

urlpatterns = [
    path("kpis/", DashboardKPIView.as_view(), name="report-kpis"),
    path("analytics/", AnalyticsView.as_view(), name="report-analytics"),
    path("export/bookings.csv", ExportBookingsCSVView.as_view(), name="export-bookings"),
    path("super-admin/overview/", SuperAdminOverviewView.as_view(), name="super-admin-overview"),
    path("super-admin/activity/", SuperAdminActivityView.as_view(), name="super-admin-activity"),
    path("super-admin/users/", SuperAdminUsersView.as_view(), name="super-admin-users"),
    path("super-admin/shops/", SuperAdminShopsView.as_view(), name="super-admin-shops"),
    path("super-admin/bookings/", SuperAdminBookingsView.as_view(), name="super-admin-bookings"),
]
