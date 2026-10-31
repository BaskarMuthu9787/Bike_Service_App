from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import BookingViewSet, NearbyRequestsView

router = DefaultRouter()
router.register("", BookingViewSet, basename="booking")

urlpatterns = [
    path("nearby-requests/", NearbyRequestsView.as_view(), name="nearby-requests"),
    path("", include(router.urls)),
]
