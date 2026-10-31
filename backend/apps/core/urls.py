from django.urls import path

from .views import ReverseGeocodeView, RouteView

urlpatterns = [
    path("reverse/", ReverseGeocodeView.as_view(), name="geo-reverse"),
    path("route/", RouteView.as_view(), name="geo-route"),
]
