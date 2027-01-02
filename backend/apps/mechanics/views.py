from rest_framework import generics, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsAdminRole, IsMechanic

from .models import MechanicProfile, ServiceCategory
from .serializers import (
    ApprovalSerializer,
    AvailabilitySerializer,
    LocationUpdateSerializer,
    MechanicProfileSerializer,
    MechanicPublicSerializer,
    MechanicRegisterSerializer,
    ServiceCategorySerializer,
    VehiclesSerializer,
)
from .services import MechanicService


class ServiceCategoryViewSet(viewsets.ModelViewSet):
    queryset = ServiceCategory.active.filter(is_active=True)
    serializer_class = ServiceCategorySerializer

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [permissions.AllowAny()]
        return [IsAdminRole()]


class MechanicRegisterView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = MechanicRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = MechanicService.register_mechanic(request.user, **serializer.validated_data)
        return Response(MechanicProfileSerializer(profile).data, status=status.HTTP_201_CREATED)


class MechanicMeView(generics.RetrieveUpdateAPIView):
    permission_classes = [IsMechanic]
    serializer_class = MechanicProfileSerializer

    def get_object(self):
        from rest_framework.exceptions import NotFound

        try:
            return self.request.user.mechanic_profile
        except MechanicProfile.DoesNotExist as exc:
            raise NotFound("Mechanic profile not found") from exc


class MechanicVehiclesView(APIView):
    """What this mechanic repairs: bikes, cars or both."""

    permission_classes = [IsMechanic]

    def post(self, request):
        from .workshop_team import is_workshop_colleague

        serializer = VehiclesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = MechanicProfile.active.filter(user=request.user).first()
        if not profile or is_workshop_colleague(request.user):
            return Response({"detail": "Only a workshop owner can change this"}, status=status.HTTP_403_FORBIDDEN)
        try:
            MechanicService.set_vehicles(profile, **serializer.validated_data)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(MechanicProfileSerializer(profile).data)


class MechanicAvailabilityView(APIView):
    permission_classes = [IsMechanic]

    def post(self, request):
        serializer = AvailabilitySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            profile = MechanicService.set_availability(
                request.user.mechanic_profile,
                serializer.validated_data["is_online"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(MechanicProfileSerializer(profile).data)


class MechanicHeartbeatView(APIView):
    permission_classes = [IsMechanic]

    def post(self, request):
        profile = getattr(request.user, "mechanic_profile", None)
        if profile:
            MechanicService.heartbeat(profile)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MechanicLocationView(APIView):
    permission_classes = [IsMechanic]

    def post(self, request):
        serializer = LocationUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = MechanicService.update_location(
            request.user.mechanic_profile,
            serializer.validated_data["latitude"],
            serializer.validated_data["longitude"],
        )
        return Response(MechanicProfileSerializer(profile).data)


class NearbyMechanicsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            lat = float(request.query_params["lat"])
            lng = float(request.query_params["lng"])
        except (KeyError, ValueError, TypeError):
            return Response({"detail": "lat and lng required"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            radius = float(request.query_params["radius_km"])
        except (KeyError, ValueError):
            radius = None
        service_mode = request.query_params.get("service_mode", "pickup").strip()
        if service_mode not in ("pickup", "workshop_visit"):
            service_mode = "pickup"
        vertical = request.query_params.get("vertical", "bike").strip()
        if vertical not in ("bike", "car"):
            vertical = "bike"
        results = MechanicService.nearby_mechanics(
            lat, lng, radius, service_mode=service_mode, vertical=vertical
        )
        data = []
        for profile, dist in results:
            payload = MechanicPublicSerializer(profile).data
            payload["distance_km"] = round(dist, 2)
            data.append(payload)
        return Response(data)


class MechanicAdminViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [IsAdminRole]
    serializer_class = MechanicProfileSerializer
    queryset = MechanicProfile.active.select_related("user").all()
    filterset_fields = ["approval_status", "is_online"]
    search_fields = ["user__email", "user__phone", "user__first_name"]

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        serializer = ApprovalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = MechanicService.approve(
            self.get_object(),
            request.user,
            approve=serializer.validated_data["approve"],
            reason=serializer.validated_data.get("reason", ""),
        )
        return Response(MechanicProfileSerializer(profile).data)

    @action(detail=True, methods=["post"], url_path="vehicle-request")
    def vehicle_request(self, request, pk=None):
        serializer = ApprovalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            profile = MechanicService.decide_vehicle(
                self.get_object(), request.user, serializer.validated_data["approve"]
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(MechanicProfileSerializer(profile).data)
