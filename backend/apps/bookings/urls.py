from django.urls import include, path, re_path
from rest_framework.routers import DefaultRouter

from .car_parts_views import (
    CarPartActionView,
    CarPartMoveView,
    CarPartPhotoView,
    CarPartQuotesView,
    CarPartsView,
    CarPartView,
    CarVinView,
    ShowroomsView,
)
from .views import BookingViewSet, NearbyRequestsView

router = DefaultRouter()
router.register("", BookingViewSet, basename="booking")

urlpatterns = [
    path("nearby-requests/", NearbyRequestsView.as_view(), name="nearby-requests"),
    path("<int:booking_id>/car-parts/", CarPartsView.as_view(), name="car-parts"),
    path("<int:booking_id>/car-parts/vin/", CarVinView.as_view(), name="car-parts-vin"),
    path("<int:booking_id>/car-parts/<int:part_id>/", CarPartView.as_view(), name="car-part"),
    path("<int:booking_id>/car-parts/<int:part_id>/quotes/", CarPartQuotesView.as_view(), name="car-part-quotes"),
    re_path(
        r"^(?P<booking_id>\d+)/car-parts/(?P<part_id>\d+)/(?P<step>collected|handed-over)/$",
        CarPartMoveView.as_view(),
        name="car-part-move",
    ),
    re_path(
        r"^(?P<booking_id>\d+)/car-parts/(?P<part_id>\d+)/(?P<kind>photo|bill-photo)/$",
        CarPartPhotoView.as_view(),
        name="car-part-photo",
    ),
    path("<int:booking_id>/showrooms/", ShowroomsView.as_view(), name="car-showrooms"),
    path("<int:booking_id>/car-parts/<int:part_id>/<slug:action>/", CarPartActionView.as_view(), name="car-part-action"),
    path("", include(router.urls)),
]
