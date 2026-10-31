from django.conf import settings
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsAdminRole, IsCustomer, IsMechanic

from .models import Booking, BookingMedia
from .serializers import (
    BookingCreateSerializer,
    BookingMediaSerializer,
    BookingSerializer,
    EstimateSerializer,
    StatusUpdateSerializer,
)
from .services import BookingService


class BookingViewSet(viewsets.ModelViewSet):
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    filterset_fields = ["status", "service_type"]
    search_fields = ["booking_number", "issue_description"]
    ordering_fields = ["created_at", "scheduled_at", "total_amount"]

    def get_serializer_class(self):
        if self.action == "create":
            return BookingCreateSerializer
        return BookingSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Booking.active.select_related("customer", "bike", "mechanic", "mechanic__user").prefetch_related(
            "media", "estimate_items", "status_history"
        )
        if user.role == "admin" or user.is_staff:
            return qs
        if user.role == "mechanic":
            return qs.filter(mechanic__user=user)
        return qs.filter(customer=user)

    def get_permissions(self):
        if self.action == "create":
            return [IsCustomer()]
        return [permissions.IsAuthenticated()]

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        booking = serializer.save()
        files = request.FILES.getlist("media") or request.FILES.getlist("images")
        for f in files:
            BookingMedia.objects.create(
                booking=booking,
                file=f,
                media_type=BookingMedia.MediaType.ISSUE,
                created_by=request.user,
            )
        return Response(BookingSerializer(booking).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], permission_classes=[IsMechanic])
    def accept(self, request, pk=None):
        booking = self.get_object() if False else Booking.active.filter(pk=pk).first()
        booking = Booking.active.get(pk=pk)
        try:
            booking = BookingService.accept_booking(
                booking,
                request.user.mechanic_profile,
                request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], permission_classes=[IsMechanic])
    def reject(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        try:
            booking = BookingService.transition(
                booking,
                Booking.Status.REJECTED,
                request.user,
                request.data.get("note", "Rejected"),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"])
    def status(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        serializer = StatusUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            booking = BookingService.transition(
                booking,
                serializer.validated_data["status"],
                request.user,
                serializer.validated_data.get("note", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], permission_classes=[IsMechanic])
    def estimate(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        if booking.mechanic_id != request.user.mechanic_profile.id:
            return Response({"detail": "Not your booking"}, status=status.HTTP_403_FORBIDDEN)
        serializer = EstimateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        items = serializer.validated_data["items"]
        booking = BookingService.set_estimate(
            booking,
            items,
            request.user,
        )
        if getattr(settings, "PARTS_MARKETPLACE_ENABLED", False):
            has_parts = any(i.get("item_type") == "part" for i in items)
            if has_parts and booking.customer_id:
                from apps.notifications.services import notify_user

                notify_user(
                    booking.customer,
                    title="Parts needed for your service",
                    body=f"Compare nearby shops for parts on {booking.booking_number}.",
                    data={"booking_id": booking.id, "booking_number": booking.booking_number},
                )
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def upload_media(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        media_type = request.data.get("media_type", BookingMedia.MediaType.ISSUE)
        files = request.FILES.getlist("files") or ([request.FILES["file"]] if "file" in request.FILES else [])
        created = []
        for f in files:
            m = BookingMedia.objects.create(
                booking=booking,
                file=f,
                media_type=media_type,
                caption=request.data.get("caption", ""),
                created_by=request.user,
            )
            created.append(m)
        return Response(BookingMediaSerializer(created, many=True).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], permission_classes=[IsCustomer])
    def cancel(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        reason = request.data.get("reason", "")
        booking.cancellation_reason = reason
        booking.save(update_fields=["cancellation_reason"])
        try:
            booking = BookingService.transition(
                booking,
                Booking.Status.CANCELLED,
                request.user,
                reason,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)


class NearbyRequestsView(APIView):
    permission_classes = [IsMechanic]

    def get(self, request):
        results = BookingService.nearby_open_requests(request.user.mechanic_profile)
        data = []
        for booking, dist in results:
            payload = BookingSerializer(booking).data
            payload["distance_km"] = round(dist, 2)
            data.append(payload)
        return Response(data)
