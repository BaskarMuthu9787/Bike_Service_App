import mimetypes

from django.conf import settings
from django.db.models import Prefetch
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsAdminRole, IsCustomer, IsMechanic

from apps.mechanics.workshop_team import is_workshop_colleague

from .access import (
    can_accept_booking,
    can_share_trip,
    can_start_return_trip,
    can_submit_estimate,
    can_update_status,
)
from .handover import handover_step, resend_handover_otp, submit_handover, verify_handover_otp
from .repair_options import decide_repair_options, submit_repair_proposal
from .leg_assignments import (
    assign_booking_leg,
    confirm_leg_payout,
    owner_self_run_leg,
    respond_to_leg_assignment,
)
from .models import Booking, BookingMedia, BookingRepairOption
from .serializers import (
    CancelSerializer,
    BookingCreateSerializer,
    BookingMediaSerializer,
    BookingSerializer,
    AssignLegSerializer,
    RespondLegSerializer,
    ConfirmLegPayoutSerializer,
    SelfRunLegSerializer,
    RepairProposalSerializer,
    RepairDecideSerializer,
    EstimateSerializer,
    BillAdjustSerializer,
    ReturnPreferenceSerializer,
    ShareTripSerializer,
    StatusUpdateSerializer,
    HandoverSubmitSerializer,
    HandoverVerifySerializer,
)
from .logistics import preview_booking_price
from .media_limits import validate_booking_media_files
from .services import BookingService, cancellation_quote


class BookingViewSet(viewsets.ModelViewSet):
    # No DELETE: it would erase refunds, disputes and handover proof with the booking.
    http_method_names = ["get", "post", "put", "patch", "head", "options"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    filterset_fields = ["status", "service_type", "vertical"]
    search_fields = ["booking_number", "issue_description"]
    ordering_fields = ["created_at", "scheduled_at", "total_amount"]

    def get_serializer_class(self):
        if self.action == "create":
            return BookingCreateSerializer
        return BookingSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Booking.active.select_related(
            "customer", "bike", "car", "mechanic", "mechanic__user"
        ).prefetch_related(
            "media",
            "estimate_items",
            Prefetch(
                "repair_options",
                queryset=BookingRepairOption.objects.filter(is_deleted=False),
            ),
            "car_parts__listed_quote__place",
            "status_history",
            "handovers__photos",
            "refund_requests",
            "leg_assignments",
            "leg_assignments__assigned_user",
        )
        if user.role == "admin" or user.is_staff:
            return qs
        if user.role == "mechanic":
            from django.db.models import Q

            from .models import BookingLegAssignment

            return qs.filter(
                Q(mechanic__user=user)
                | Q(
                    leg_assignments__assigned_user=user,
                    leg_assignments__status__in=(
                        BookingLegAssignment.Status.PENDING,
                        BookingLegAssignment.Status.ACTIVE,
                    ),
                )
            ).distinct()
        return qs.filter(customer=user)

    def get_permissions(self):
        if self.action == "create":
            return [IsCustomer()]
        # Honours permission_classes set on each @action (default: IsAuthenticated).
        return super().get_permissions()

    def list(self, request, *args, **kwargs):
        BookingService.expire_stale_requests()
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        BookingService.expire_stale_requests(booking_id=kwargs.get("pk"))
        return super().retrieve(request, *args, **kwargs)

    @action(detail=False, methods=["get"], url_path="price-preview")
    def price_preview(self, request):
        from apps.mechanics.models import MechanicProfile

        mechanic_id = request.query_params.get("mechanic_id")
        service_mode = request.query_params.get("service_mode") or Booking.ServiceMode.PICKUP
        lat = request.query_params.get("lat")
        lng = request.query_params.get("lng")
        if not mechanic_id or lat in (None, "") or lng in (None, ""):
            return Response(
                {"detail": "mechanic_id, lat, and lng are required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if service_mode not in (Booking.ServiceMode.PICKUP, Booking.ServiceMode.WORKSHOP_VISIT):
            return Response({"detail": "Invalid service_mode"}, status=status.HTTP_400_BAD_REQUEST)
        vertical = request.query_params.get("vertical") or Booking.Vertical.BIKE
        if vertical not in Booking.Vertical.values:
            return Response({"detail": "Invalid vertical"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            mechanic = MechanicProfile.objects.get(pk=mechanic_id)
            latitude = float(lat)
            longitude = float(lng)
        except (MechanicProfile.DoesNotExist, TypeError, ValueError):
            return Response({"detail": "Invalid mechanic or coordinates"}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            preview_booking_price(
                mechanic=mechanic,
                latitude=latitude,
                longitude=longitude,
                service_mode=service_mode,
                vertical=vertical,
            )
        )

    def create(self, request, *args, **kwargs):
        files = request.FILES.getlist("media") or request.FILES.getlist("images")
        try:
            validate_booking_media_files(files)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        booking = serializer.save()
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
        if not can_accept_booking(request.user):
            return Response(
                {"detail": "Workshop colleagues cannot accept new customer requests"},
                status=status.HTTP_403_FORBIDDEN,
            )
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
        if not can_accept_booking(request.user):
            return Response(
                {"detail": "Workshop colleagues cannot reject customer requests"},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            booking = BookingService.reject_booking(
                booking,
                request.user.mechanic_profile,
                request.user,
                request.data.get("reason") or request.data.get("note") or "",
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["get"], url_path="cancel-quote")
    def cancel_quote(self, request, pk=None):
        return Response(cancellation_quote(self.get_object(), request.user))

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        booking = get_object_or_404(self.get_queryset(), pk=pk)
        sent = CancelSerializer(data=request.data)
        sent.is_valid(raise_exception=True)
        agreed = sent.validated_data.get("agreed_total")
        try:
            booking = BookingService.cancel_booking(
                booking,
                request.user,
                request.data.get("reason") or request.data.get("note") or "",
                agreed_total=agreed,
            )
        except ValueError as exc:
            detail = str(exc)
            code = (
                status.HTTP_403_FORBIDDEN
                if "cannot cancel" in detail.lower() or "colleagues cannot" in detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            return Response({"detail": detail}, status=code)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="complete-cancel-return")
    def complete_cancel_return(self, request, pk=None):
        booking = get_object_or_404(self.get_queryset(), pk=pk)
        try:
            booking = BookingService.complete_cancellation_return(booking, request.user)
        except ValueError as exc:
            detail = str(exc)
            code = (
                status.HTTP_403_FORBIDDEN
                if "only the workshop owner" in detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            return Response({"detail": detail}, status=code)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"])
    def status(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        serializer = StatusUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = serializer.validated_data["status"]
        if new_status == Booking.Status.CANCELLED:
            return Response(
                {"detail": "Use cancel with a reason instead of a status change"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not can_update_status(request.user, booking, new_status):
            return Response({"detail": "Not allowed for this status change"}, status=status.HTTP_403_FORBIDDEN)
        try:
            booking = BookingService.transition(
                booking,
                new_status,
                request.user,
                serializer.validated_data.get("note", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], permission_classes=[IsMechanic])
    def estimate(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        if not can_submit_estimate(request.user, booking):
            return Response({"detail": "Not your booking"}, status=status.HTTP_403_FORBIDDEN)
        serializer = EstimateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        items = serializer.validated_data["items"]
        try:
            booking = BookingService.set_estimate(
                booking,
                items,
                request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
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

    @action(detail=True, methods=["post"], url_path="adjust-bill", permission_classes=[IsMechanic])
    def adjust_bill(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        if not can_submit_estimate(request.user, booking):
            return Response({"detail": "Not your booking"}, status=status.HTTP_403_FORBIDDEN)
        serializer = BillAdjustSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if not any(k in data for k in ("items", "pickup_fee", "drop_fee", "discount_amount")):
            return Response({"detail": "No bill fields to update"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            booking = BookingService.adjust_bill(
                booking,
                request.user,
                items=data.get("items"),
                pickup_fee=data.get("pickup_fee"),
                drop_fee=data.get("drop_fee"),
                discount_amount=data.get("discount_amount"),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="approve-bill", permission_classes=[IsCustomer])
    def approve_bill(self, request, pk=None):
        booking = get_object_or_404(self.get_queryset(), pk=pk)
        try:
            BookingService.approve_changed_bill(booking, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return self._booking_response(pk)

    @action(detail=True, methods=["post"], permission_classes=[IsCustomer])
    def settle(self, request, pk=None):
        """Accept a bill that the advance already covers. Anything extra is refunded."""
        from apps.payments.services import PaymentService

        booking = self.get_object()
        try:
            PaymentService.settle_with_advance(booking, request.user)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return self._booking_response(pk)

    def _booking_response(self, pk):
        return Response(BookingSerializer(self.get_queryset().get(pk=pk)).data)

    def _handover_booking(self, request, pk):
        """The booking, if this user is the one doing the current handover."""
        booking = get_object_or_404(self.get_queryset(), pk=pk)
        step = handover_step(booking)
        if step and not can_update_status(request.user, booking, step[1]):
            return booking, Response(
                {"detail": "Only the person running this trip can do the handover"},
                status=status.HTTP_403_FORBIDDEN,
            )
        return booking, None

    @action(
        detail=True,
        methods=["post"],
        permission_classes=[IsMechanic],
        parser_classes=[MultiPartParser, FormParser],
    )
    def handover(self, request, pk=None):
        booking, denied = self._handover_booking(request, pk)
        if denied:
            return denied
        serializer = HandoverSubmitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            submit_handover(
                booking,
                request.user,
                photos=request.FILES.getlist("photos"),
                **serializer.validated_data,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return self._booking_response(pk)

    @action(
        detail=True, methods=["post"], url_path="handover/resend-otp", permission_classes=[IsMechanic]
    )
    def handover_resend_otp(self, request, pk=None):
        booking, denied = self._handover_booking(request, pk)
        if denied:
            return denied
        try:
            resend_handover_otp(booking)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return self._booking_response(pk)

    @action(
        detail=True, methods=["post"], url_path="handover/verify", permission_classes=[IsMechanic]
    )
    def handover_verify(self, request, pk=None):
        booking, denied = self._handover_booking(request, pk)
        if denied:
            return denied
        serializer = HandoverVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            verify_handover_otp(booking, request.user, serializer.validated_data["otp"])
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return self._booking_response(pk)

    @action(detail=True, methods=["post"], url_path="repair-proposal", permission_classes=[IsMechanic])
    def repair_proposal(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        serializer = RepairProposalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            submit_repair_proposal(
                booking,
                serializer.validated_data["items"],
                request.user,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        booking = self.get_queryset().get(pk=pk)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="decide-repairs", permission_classes=[IsCustomer])
    def decide_repairs(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        serializer = RepairDecideSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            decide_repair_options(
                booking,
                serializer.validated_data["decisions"],
                request.user,
                self_collect=serializer.validated_data.get("self_collect_part_ids") or [],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        booking = self.get_queryset().get(pk=pk)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser, FormParser])
    def upload_media(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        media_type = request.data.get("media_type", BookingMedia.MediaType.ISSUE)
        files = request.FILES.getlist("files") or ([request.FILES["file"]] if "file" in request.FILES else [])
        try:
            validate_booking_media_files(files)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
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

    @action(detail=True, methods=["get"], url_path=r"media/(?P<media_id>[0-9]+)/download")
    def download_media(self, request, pk=None, media_id=None):
        booking = self.get_queryset().filter(pk=pk).first()
        if not booking:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        media = booking.media.filter(pk=media_id).first()
        if not media or not media.file:
            return Response({"detail": "Attachment not found"}, status=status.HTTP_404_NOT_FOUND)
        name = media.file.name.split("/")[-1]
        content_type, _ = mimetypes.guess_type(name)
        response = FileResponse(
            media.file.open("rb"),
            content_type=content_type or "application/octet-stream",
            as_attachment=True,
            filename=name,
        )
        return response

    @action(detail=True, methods=["post"], url_path="return-preference", permission_classes=[IsCustomer])
    def return_preference(self, request, pk=None):
        booking = self.get_queryset().get(pk=pk)
        if booking.customer_id != request.user.id:
            return Response({"detail": "Not your booking"}, status=status.HTTP_403_FORBIDDEN)
        serializer = ReturnPreferenceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            booking = BookingService.set_return_preference(
                booking,
                drop_mode=data["drop_mode"],
                user=request.user,
                drop_address_line=data.get("drop_address_line", ""),
                drop_landmark=data.get("drop_landmark", ""),
                drop_city=data.get("drop_city", ""),
                drop_pincode=data.get("drop_pincode", ""),
                drop_latitude=data.get("drop_latitude"),
                drop_longitude=data.get("drop_longitude"),
                drop_contact_name=data.get("drop_contact_name", ""),
                drop_contact_phone=data.get("drop_contact_phone", ""),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="start-return-trip", permission_classes=[IsMechanic])
    def start_return_trip(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        if not can_start_return_trip(request.user, booking):
            return Response({"detail": "Only the workshop owner can start return delivery"}, status=status.HTTP_403_FORBIDDEN)
        try:
            booking = BookingService.start_return_trip(booking, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="share-trip", permission_classes=[IsMechanic])
    def share_trip(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        if not can_share_trip(request.user, booking):
            return Response({"detail": "Cannot share trip for this booking"}, status=status.HTTP_403_FORBIDDEN)
        serializer = ShareTripSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            booking = BookingService.share_trip(
                booking,
                request.user.mechanic_profile,
                request.user,
                latitude=data.get("latitude"),
                longitude=data.get("longitude"),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="assign-leg", permission_classes=[IsMechanic])
    def assign_leg(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        serializer = AssignLegSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            assign_booking_leg(
                booking,
                request.user,
                leg=serializer.validated_data["leg"],
                member_id=serializer.validated_data["member_id"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        booking = self.get_queryset().get(pk=pk)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="respond-leg", permission_classes=[IsMechanic])
    def respond_leg(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        serializer = RespondLegSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            respond_to_leg_assignment(
                booking,
                request.user,
                action=serializer.validated_data["action"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        # Decline cancels the assignment, so the colleague queryset no longer includes this booking.
        visible = self.get_queryset().filter(pk=pk).first()
        payload = visible or booking
        payload.refresh_from_db()
        return Response(BookingSerializer(payload, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="confirm-leg-payout", permission_classes=[IsMechanic])
    def confirm_leg_payout_action(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        serializer = ConfirmLegPayoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            confirm_leg_payout(
                booking,
                request.user,
                assignment_id=serializer.validated_data["assignment_id"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        booking = self.get_queryset().get(pk=pk)
        return Response(BookingSerializer(booking).data)

    @action(detail=True, methods=["post"], url_path="self-run-leg", permission_classes=[IsMechanic])
    def self_run_leg(self, request, pk=None):
        booking = Booking.active.get(pk=pk)
        if is_workshop_colleague(request.user):
            return Response({"detail": "Workshop owner only"}, status=status.HTTP_403_FORBIDDEN)
        serializer = SelfRunLegSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            owner_self_run_leg(booking, request.user, leg=serializer.validated_data["leg"])
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        booking = self.get_queryset().get(pk=pk)
        return Response(BookingSerializer(booking).data)


class NearbyRequestsView(APIView):
    permission_classes = [IsMechanic]

    def get(self, request):
        if is_workshop_colleague(request.user):
            return Response([])
        results = BookingService.nearby_open_requests(request.user.mechanic_profile)
        data = []
        for booking, dist in results:
            payload = BookingSerializer(booking).data
            payload["distance_km"] = round(dist, 2)
            data.append(payload)
        return Response(data)
