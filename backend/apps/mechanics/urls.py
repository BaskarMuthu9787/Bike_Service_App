from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    MechanicAdminViewSet,
    MechanicAvailabilityView,
    MechanicHeartbeatView,
    MechanicLocationView,
    MechanicMeView,
    MechanicRegisterView,
    MechanicVehiclesView,
    NearbyMechanicsView,
    ServiceCategoryViewSet,
)
from .views_team import (
    WorkshopContextView,
    WorkshopColleagueAvailabilityView,
    WorkshopMyLegsView,
    WorkshopTeamListCreateView,
    WorkshopTeamMemberDetailView,
)

router = DefaultRouter()
router.register("categories", ServiceCategoryViewSet, basename="service-category")
router.register("admin", MechanicAdminViewSet, basename="mechanic-admin")

urlpatterns = [
    path("register/", MechanicRegisterView.as_view(), name="mechanic-register"),
    path("me/", MechanicMeView.as_view(), name="mechanic-me"),
    path("me/vehicles/", MechanicVehiclesView.as_view(), name="mechanic-vehicles"),
    path("availability/", MechanicAvailabilityView.as_view(), name="mechanic-availability"),
    path("heartbeat/", MechanicHeartbeatView.as_view(), name="mechanic-heartbeat"),
    path("location/", MechanicLocationView.as_view(), name="mechanic-location"),
    path("nearby/", NearbyMechanicsView.as_view(), name="mechanic-nearby"),
    path("workshop/context/", WorkshopContextView.as_view(), name="mechanic-workshop-context"),
    path("workshop/my-legs/", WorkshopMyLegsView.as_view(), name="mechanic-workshop-my-legs"),
    path(
        "workshop/my-availability/",
        WorkshopColleagueAvailabilityView.as_view(),
        name="mechanic-workshop-my-availability",
    ),
    path("team/members/", WorkshopTeamListCreateView.as_view(), name="mechanic-team-members"),
    path("team/members/<int:pk>/", WorkshopTeamMemberDetailView.as_view(), name="mechanic-team-member"),
    path("", include(router.urls)),
]
