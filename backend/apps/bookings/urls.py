from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .car_parts_views import CarPartActionView, CarPartQuotesView, CarPartsView, CarPartView, CarVinView
from .views import BookingViewSet, NearbyRequestsView

router = DefaultRouter()
router.register("", BookingViewSet, basename="booking")

urlpatterns = [
    path("nearby-requests/", NearbyRequestsView.as_view(), name="nearby-requests"),
    path("<int:booking_id>/car-parts/", CarPartsView.as_view(), name="car-parts"),
    path("<int:booking_id>/car-parts/vin/", CarVinView.as_view(), name="car-parts-vin"),
    path("<int:booking_id>/car-parts/<int:part_id>/", CarPartView.as_view(), name="car-part"),
    path("<int:booking_id>/car-parts/<int:part_id>/quotes/", CarPartQuotesView.as_view(), name="car-part-quotes"),
    path("<int:booking_id>/car-parts/<int:part_id>/<slug:action>/", CarPartActionView.as_view(), name="car-part-action"),
    path("", include(router.urls)),
]
