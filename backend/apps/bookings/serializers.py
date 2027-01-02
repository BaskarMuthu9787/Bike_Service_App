from decimal import Decimal, ROUND_HALF_UP

from rest_framework import serializers

from apps.bikes.car_serializers import CarSerializer
from apps.bikes.models import Bike, Car
from apps.bikes.serializers import BikeSerializer
from apps.mechanics.serializers import MechanicPublicSerializer
from apps.mechanics.workshop_team import is_workshop_colleague

from .models import (
    Booking,
    BookingLegAssignment,
    BookingMedia,
    BookingRepairOption,
    BookingStatusHistory,
    EstimateLineItem,
    HandoverRecord,
)
from .access import run_is_over
from .services import BookingService, inspection_fee_amount


class GpsCoordField(serializers.DecimalField):
    """Browser GPS often exceeds model max_digits before decimal validation runs."""

    def to_internal_value(self, data):
        if data in (None, ""):
            return super().to_internal_value(data)
        rounded = Decimal(str(data)).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
        return super().to_internal_value(rounded)


class BookingMediaSerializer(serializers.ModelSerializer):
    """`file` is the signed-in download address, never a public storage link."""

    file = serializers.SerializerMethodField()
    filename = serializers.SerializerMethodField()

    class Meta:
        model = BookingMedia
        fields = ("id", "file", "filename", "media_type", "caption", "created_at")
        read_only_fields = ("id", "created_at")

    def get_file(self, obj):
        return f"/api/v1/bookings/{obj.booking_id}/media/{obj.id}/download/"

    def get_filename(self, obj):
        return obj.file.name.rsplit("/", 1)[-1]


class EstimateLineItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = EstimateLineItem
        fields = ("id", "item_type", "description", "quantity", "unit_price", "total_price")
        read_only_fields = ("id", "total_price")


class StatusHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = BookingStatusHistory
        fields = ("from_status", "to_status", "note", "created_at", "changed_by")


def leg_payout_for_viewer(serializer, assignment) -> str | None:
    """Staff pay is between the workshop and its colleague; customers do not see it."""
    from .leg_assignments import expected_payout

    user = getattr(serializer.context.get("request"), "user", None)
    if not user or getattr(user, "role", "") == "customer":
        return None
    return str(expected_payout(assignment))


class BookingLegAssignmentSerializer(serializers.ModelSerializer):
    assigned_user_name = serializers.SerializerMethodField()
    leg_label = serializers.CharField(source="get_leg_display", read_only=True)
    expected_payout = serializers.SerializerMethodField()

    class Meta:
        model = BookingLegAssignment
        fields = (
            "id",
            "leg",
            "leg_label",
            "status",
            "assigned_user",
            "assigned_user_name",
            "completed_at",
            "expected_payout",
            "payout_amount",
            "payout_paid_at",
            "created_at",
        )

    def get_expected_payout(self, obj):
        return leg_payout_for_viewer(self, obj)

    def get_assigned_user_name(self, obj):
        u = obj.assigned_user
        name = f"{u.first_name} {u.last_name}".strip()
        return name or u.email or u.phone or str(u.pk)


class AssignLegSerializer(serializers.Serializer):
    leg = serializers.ChoiceField(choices=BookingLegAssignment.Leg.choices)
    member_id = serializers.IntegerField(min_value=1)


class CancelSerializer(serializers.Serializer):
    agreed_total = serializers.DecimalField(
        max_digits=10, decimal_places=2, min_value=0, required=False, allow_null=True
    )


class RespondLegSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=("accept", "decline"))


class ColleagueLegHistorySerializer(serializers.ModelSerializer):
    booking_id = serializers.IntegerField(read_only=True)
    booking_number = serializers.CharField(source="booking.booking_number", read_only=True)
    leg_label = serializers.CharField(source="get_leg_display", read_only=True)
    expected_payout = serializers.SerializerMethodField()

    class Meta:
        model = BookingLegAssignment
        fields = (
            "id",
            "booking_id",
            "booking_number",
            "leg",
            "leg_label",
            "status",
            "expected_payout",
            "payout_amount",
            "payout_paid_at",
            "completed_at",
            "created_at",
        )

    def get_expected_payout(self, obj):
        return leg_payout_for_viewer(self, obj)


class ConfirmLegPayoutSerializer(serializers.Serializer):
    assignment_id = serializers.IntegerField(min_value=1)


class SelfRunLegSerializer(serializers.Serializer):
    leg = serializers.ChoiceField(choices=BookingLegAssignment.Leg.choices)


class BookingRepairOptionSerializer(serializers.ModelSerializer):
    work_type_label = serializers.CharField(source="get_work_type_display", read_only=True)
    display_label = serializers.SerializerMethodField()
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = BookingRepairOption
        fields = (
            "id",
            "work_type",
            "work_type_label",
            "description",
            "display_label",
            "labour_amount",
            "parts_amount",
            "line_total",
            "customer_decision",
            "decided_at",
        )

    def get_display_label(self, obj):
        return obj.display_label()

    def get_line_total(self, obj):
        return str(obj.line_total)


class RepairOptionInputSerializer(serializers.Serializer):
    work_type = serializers.ChoiceField(choices=BookingRepairOption.WorkType.choices)
    description = serializers.CharField(max_length=255, required=False, allow_blank=True)
    labour_amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    parts_amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    car_part_ids = serializers.ListField(child=serializers.IntegerField(), required=False)


class RepairProposalSerializer(serializers.Serializer):
    items = RepairOptionInputSerializer(many=True, min_length=1)


class RepairDecideItemSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    decision = serializers.ChoiceField(choices=("approve", "defer"))


class RepairDecideSerializer(serializers.Serializer):
    decisions = RepairDecideItemSerializer(many=True, min_length=1)
    self_collect_part_ids = serializers.ListField(child=serializers.IntegerField(), required=False)


class HandoverRecordSerializer(serializers.ModelSerializer):
    """Never exposes the OTP or its hash."""

    leg_label = serializers.CharField(source="get_leg_display", read_only=True)
    fuel_level_label = serializers.CharField(source="get_fuel_level_display", read_only=True)
    photo_ids = serializers.SerializerMethodField()

    class Meta:
        model = HandoverRecord
        fields = (
            "id",
            "leg",
            "leg_label",
            "odometer_km",
            "fuel_level",
            "fuel_level_label",
            "photo_ids",
            "otp_sent_at",
            "otp_expires_at",
            "verified_at",
        )
        read_only_fields = fields

    def get_photo_ids(self, obj):
        return [photo.id for photo in obj.photos.all() if not photo.is_deleted]


class HandoverSubmitSerializer(serializers.Serializer):
    odometer_km = serializers.IntegerField(min_value=0, max_value=2_000_000)
    fuel_level = serializers.ChoiceField(choices=HandoverRecord.FuelLevel.choices)


class HandoverVerifySerializer(serializers.Serializer):
    otp = serializers.CharField(min_length=6, max_length=6)


class BookingSerializer(serializers.ModelSerializer):
    media = serializers.SerializerMethodField()
    handovers = HandoverRecordSerializer(many=True, read_only=True)
    refund_requests = serializers.SerializerMethodField()
    inspection_fee = serializers.SerializerMethodField()
    car_parts = serializers.SerializerMethodField()
    estimate_items = serializers.SerializerMethodField()
    repair_options = serializers.SerializerMethodField()
    status_history = StatusHistorySerializer(many=True, read_only=True)
    bike_detail = BikeSerializer(source="bike", read_only=True)
    car_detail = CarSerializer(source="car", read_only=True)
    mechanic_detail = MechanicPublicSerializer(source="mechanic", read_only=True)
    amount_due = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    distance_km = serializers.FloatField(read_only=True, required=False)
    leg_assignments = BookingLegAssignmentSerializer(many=True, read_only=True)
    field_runner = serializers.SerializerMethodField()
    customer_contact = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "booking_number",
            "customer",
            "vertical",
            "bike",
            "bike_detail",
            "car",
            "car_detail",
            "mechanic",
            "mechanic_detail",
            "service_type",
            "issue_description",
            "status",
            "address_line",
            "landmark",
            "city",
            "pincode",
            "latitude",
            "longitude",
            "scheduled_at",
            "service_mode",
            "is_immediate",
            "estimated_days",
            "requires_pickup",
            "labour_amount",
            "parts_amount",
            "gst_amount",
            "platform_fee",
            "discount_amount",
            "advance_paid",
            "total_amount",
            "amount_due",
            "customer_notes",
            "mechanic_notes",
            "cancellation_reason",
            "cancellation_fee",
            "cancellation_return_pending",
            "inspection_only",
            "inspection_fee",
            "bill_change_pending",
            "handovers",
            "refund_requests",
            "rejection_reason",
            "request_expires_at",
            "accepted_at",
            "completed_at",
            "paid_at",
            "media",
            "estimate_items",
            "repair_options",
            "car_parts",
            "status_history",
            "distance_km",
            "pickup_distance_km",
            "drop_distance_km",
            "pickup_fee",
            "drop_fee",
            "drop_mode",
            "drop_address_line",
            "drop_landmark",
            "drop_city",
            "drop_pincode",
            "drop_latitude",
            "drop_longitude",
            "drop_contact_name",
            "drop_contact_phone",
            "return_trip_started_at",
            "trip_share_url",
            "trip_share_leg",
            "trip_share_updated_at",
            "leg_assignments",
            "field_runner",
            "customer_contact",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "booking_number",
            "customer",
            "mechanic",
            "status",
            "labour_amount",
            "parts_amount",
            "gst_amount",
            "platform_fee",
            "total_amount",
            "advance_paid",
            "cancellation_reason",
            "cancellation_fee",
            "cancellation_return_pending",
            "inspection_only",
            "bill_change_pending",
            # Bill inputs change only through adjust-bill / return-preference, which
            # recalculate the total and ask the customer again when it goes up.
            "discount_amount",
            "pickup_fee",
            "drop_fee",
            "pickup_distance_km",
            "drop_distance_km",
            "service_mode",
            "drop_mode",
            "rejection_reason",
            "request_expires_at",
            "accepted_at",
            "completed_at",
            "paid_at",
            "created_at",
            "updated_at",
        )

    def get_media(self, obj):
        media = [m for m in obj.media.all() if not m.is_deleted]
        return BookingMediaSerializer(media, many=True, context=self.context).data

    def get_refund_requests(self, obj):
        from apps.payments.serializers import RefundRequestSerializer

        refunds = [r for r in obj.refund_requests.all() if not r.is_deleted]
        return RefundRequestSerializer(refunds, many=True).data

    def get_inspection_fee(self, obj):
        return str(inspection_fee_amount())

    def get_estimate_items(self, obj):
        # A removed line must not come back: the bill editor saves every line it receives.
        items = [item for item in obj.estimate_items.all() if not item.is_deleted]
        return EstimateLineItemSerializer(items, many=True).data

    def get_repair_options(self, obj):
        options = [o for o in obj.repair_options.all() if not o.is_deleted]
        return BookingRepairOptionSerializer(options, many=True).data

    def get_car_parts(self, obj):
        """Parts on the repair list. The other showrooms' prices stay with the garage."""
        from .car_parts import listed_part

        if obj.vertical != Booking.Vertical.CAR:
            return []
        return [
            listed_part(p)
            for p in obj.car_parts.all()
            if not p.is_deleted and p.repair_option_id and p.listed_quote_id
        ]

    def _colleague_leg_status(self, obj) -> str | None:
        """This viewer's open run on the booking, when they are a colleague and not the owner."""
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or user.is_anonymous or user.role != "mechanic":
            return None
        if obj.mechanic_id and obj.mechanic.user_id == user.id:
            return None
        statuses = {
            leg.status
            for leg in obj.leg_assignments.all()
            if leg.assigned_user_id == user.id
            and not leg.is_deleted
            and not run_is_over(leg, obj)
        }
        for status in (BookingLegAssignment.Status.ACTIVE, BookingLegAssignment.Status.PENDING):
            if status in statuses:
                return status
        return None

    def _on_parts_run(self, obj) -> bool:
        user = self.context["request"].user
        return any(
            leg.assigned_user_id == user.id
            and leg.leg == BookingLegAssignment.Leg.PARTS_COLLECT
            and leg.status in (BookingLegAssignment.Status.PENDING, BookingLegAssignment.Status.ACTIVE)
            and not leg.is_deleted
            for leg in obj.leg_assignments.all()
        )

    def get_customer_contact(self, obj):
        """For the colleague on a run: the name at once, the phone only while the run is active."""
        status = self._colleague_leg_status(obj)
        if status is None or self._on_parts_run(obj):
            return None  # the showroom trip has nothing to do with the customer
        active = status == BookingLegAssignment.Status.ACTIVE
        return {
            "name": obj.customer.full_name,
            "phone": (obj.customer.phone or "") if active else "",
        }

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if self._colleague_leg_status(obj) == BookingLegAssignment.Status.PENDING:
            data["drop_contact_phone"] = ""
        return data

    def get_field_runner(self, obj):
        from .field_runner import field_runner_payload_for_customer

        return field_runner_payload_for_customer(obj)


class BookingCreateSerializer(serializers.ModelSerializer):
    preferred_mechanic = serializers.IntegerField(required=False, allow_null=True, write_only=True)
    bike = serializers.PrimaryKeyRelatedField(queryset=Bike.active.all(), required=False, allow_null=True)
    car = serializers.PrimaryKeyRelatedField(queryset=Car.active.all(), required=False, allow_null=True)
    latitude = GpsCoordField(max_digits=9, decimal_places=6)
    longitude = GpsCoordField(max_digits=9, decimal_places=6)

    class Meta:
        model = Booking
        fields = (
            "vertical",
            "bike",
            "car",
            "service_type",
            "issue_description",
            "address_line",
            "landmark",
            "city",
            "pincode",
            "latitude",
            "longitude",
            "scheduled_at",
            "service_mode",
            "is_immediate",
            "estimated_days",
            "customer_notes",
            "preferred_mechanic",
        )

    def validate(self, attrs):
        vertical = attrs.get("vertical", Booking.Vertical.BIKE)
        bike = attrs.get("bike")
        car = attrs.get("car")
        if vertical == Booking.Vertical.BIKE:
            if not bike:
                raise serializers.ValidationError({"bike": "Select a bike for this request."})
            attrs["car"] = None
        else:
            if not car:
                raise serializers.ValidationError({"car": "Select a car for this request."})
            attrs["bike"] = None
            if not attrs.get("estimated_days") and not attrs.get("is_immediate"):
                attrs.setdefault("estimated_days", 2)
            elif vertical == Booking.Vertical.CAR and not attrs.get("estimated_days"):
                attrs.setdefault("estimated_days", 1)
        mode = attrs.get("service_mode", Booking.ServiceMode.PICKUP)
        attrs["requires_pickup"] = mode == Booking.ServiceMode.PICKUP
        if not attrs.get("is_immediate") and not attrs.get("scheduled_at"):
            raise serializers.ValidationError(
                {"scheduled_at": "Schedule date and time required when not immediate."}
            )
        preferred = self.initial_data.get("preferred_mechanic")
        if preferred:
            from apps.mechanics.models import MechanicProfile

            try:
                profile = MechanicProfile.active.get(pk=preferred)
            except (MechanicProfile.DoesNotExist, TypeError, ValueError):
                profile = None
            if profile:
                if vertical == Booking.Vertical.CAR and not profile.serves_car:
                    raise serializers.ValidationError(
                        {"preferred_mechanic": "This workshop does not handle car service."}
                    )
                if vertical == Booking.Vertical.BIKE and not profile.serves_bike:
                    raise serializers.ValidationError(
                        {"preferred_mechanic": "This mechanic does not handle bike service."}
                    )
        return attrs

    def validate_bike(self, bike):
        if bike is None:
            return None
        request = self.context["request"]
        if bike.owner_id != request.user.id:
            raise serializers.ValidationError("Bike does not belong to you")
        return bike

    def validate_car(self, car):
        if car is None:
            return None
        request = self.context["request"]
        if car.owner_id != request.user.id:
            raise serializers.ValidationError("Car does not belong to you")
        return car

    @staticmethod
    def _round_coord(value):
        """GPS often sends 15+ decimals; model allows max_digits=9, decimal_places=6."""
        d = Decimal(str(value)).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
        return d

    def validate_latitude(self, value):
        return self._round_coord(value)

    def validate_longitude(self, value):
        return self._round_coord(value)

    def validate_preferred_mechanic(self, mechanic_id):
        if mechanic_id is None:
            return None
        from apps.mechanics.models import MechanicProfile

        try:
            profile = MechanicProfile.active.get(pk=mechanic_id)
        except MechanicProfile.DoesNotExist as exc:
            raise serializers.ValidationError("Mechanic not found") from exc
        if profile.approval_status != "approved":
            raise serializers.ValidationError("Mechanic is not approved")
        if is_workshop_colleague(profile.user):
            raise serializers.ValidationError("Book the workshop, not one of its colleagues")
        if not profile.is_available:
            raise serializers.ValidationError("Mechanic is offline")
        return profile

    def create(self, validated_data):
        preferred = validated_data.pop("preferred_mechanic", None)
        bike = validated_data.pop("bike", None)
        car = validated_data.pop("car", None)
        vertical = validated_data.pop("vertical", Booking.Vertical.BIKE)
        return BookingService.create_booking(
            customer=self.context["request"].user,
            vertical=vertical,
            bike=bike,
            car=car,
            data=validated_data,
            preferred_mechanic=preferred,
        )


class ShareTripSerializer(serializers.Serializer):
    latitude = GpsCoordField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    longitude = GpsCoordField(max_digits=9, decimal_places=6, required=False, allow_null=True)


class ReturnPreferenceSerializer(serializers.Serializer):
    drop_mode = serializers.ChoiceField(choices=Booking.DropMode.choices)
    drop_address_line = serializers.CharField(required=False, allow_blank=True, max_length=255)
    drop_landmark = serializers.CharField(required=False, allow_blank=True, max_length=255)
    drop_city = serializers.CharField(required=False, allow_blank=True, max_length=100)
    drop_pincode = serializers.CharField(required=False, allow_blank=True, max_length=10)
    drop_latitude = GpsCoordField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    drop_longitude = GpsCoordField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    drop_contact_name = serializers.CharField(required=False, allow_blank=True, max_length=120)
    drop_contact_phone = serializers.CharField(required=False, allow_blank=True, max_length=20)


class StatusUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Booking.Status.choices)
    note = serializers.CharField(required=False, allow_blank=True)


class EstimateSerializer(serializers.Serializer):
    items = EstimateLineItemSerializer(many=True, required=False, default=list, allow_empty=True)


class EstimateLineItemWriteSerializer(serializers.Serializer):
    item_type = serializers.ChoiceField(choices=["labour", "part", "other"])
    description = serializers.CharField(max_length=255)
    quantity = serializers.IntegerField(min_value=1, default=1)
    unit_price = serializers.DecimalField(max_digits=10, decimal_places=2)


class BillAdjustSerializer(serializers.Serializer):
    items = EstimateLineItemWriteSerializer(many=True, required=False)
    pickup_fee = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, min_value=0
    )
    drop_fee = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=0)
    discount_amount = serializers.DecimalField(
        max_digits=10, decimal_places=2, required=False, min_value=0
    )
