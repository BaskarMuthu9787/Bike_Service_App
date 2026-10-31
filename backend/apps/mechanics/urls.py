from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    MechanicAdminViewSet,
    MechanicAvailabilityView,
    MechanicLocationView,
    MechanicMeView,
    MechanicRegisterView,
    NearbyMechanicsView,
    ServiceCategoryViewSet,
)

router = DefaultRouter()
router.register("categories", ServiceCategoryViewSet, basename="service-category")
router.register("admin", MechanicAdminViewSet, basename="mechanic-admin")

urlpatterns = [
    path("register/", MechanicRegisterView.as_view(), name="mechanic-register"),
    path("me/", MechanicMeView.as_view(), name="mechanic-me"),
    path("availability/", MechanicAvailabilityView.as_view(), name="mechanic-availability"),
    path("location/", MechanicLocationView.as_view(), name="mechanic-location"),
    path("nearby/", NearbyMechanicsView.as_view(), name="mechanic-nearby"),
    path("", include(router.urls)),
]
