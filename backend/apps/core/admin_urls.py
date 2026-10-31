from django.urls import path

from .admin_views import AdminOverviewView, GSTConfigView

urlpatterns = [
    path("overview/", AdminOverviewView.as_view(), name="admin-overview"),
    path("config/", GSTConfigView.as_view(), name="admin-config"),
]
