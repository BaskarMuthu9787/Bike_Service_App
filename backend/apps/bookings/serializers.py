from decimal import Decimal, ROUND_HALF_UP

from rest_framework import serializers

from apps.bikes.serializers import BikeSerializer
from apps.mechanics.serializers import MechanicProfileSerializer

from .models import Booking, BookingMedia, BookingStatusHistory, EstimateLineItem
from .services import BookingService


class GpsCoordField(serializers.DecimalField):
    """Browser GPS often exceeds model max_digits before decimal validation runs."""

    def to_internal_value(self, data):
        if data in (None, ""):
            return super().to_internal_value(data)
        rounded = Decimal(str(data)).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
        return super().to_internal_value(rounded)


class BookingMediaSerializer(serializers.ModelSerializer):
    class Meta:
        model = BookingMedia
        fields = ("id", "file", "media_type", "caption", "created_at")
        read_only_fields = ("id", "created_at")


class EstimateLineItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = EstimateLineItem
        fields = ("id", "item_type", "description", "quantity", "unit_price", "total_price")
        read_only_fields = ("id", "total_price")


class StatusHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = BookingStatusHistory
        fields = ("from_status", "to_status", "note", "created_at", "changed_by")


class BookingSerializer(serializers.ModelSerializer):
    media = BookingMediaSerializer(many=True, read_only=True)
    estimate_items = EstimateLineItemSerializer(many=True, read_only=True)
    status_history = StatusHistorySerializer(many=True, read_only=True)
    bike_detail = BikeSerializer(source="bike", read_only=True)
    mechanic_detail = MechanicProfileSerializer(source="mechanic", read_only=True)
    amount_due = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    distance_km = serializers.FloatField(read_only=True, required=False)

    class Meta:
        model = Booking
        fields = (
            "id",
            "booking_number",
            "customer",
            "bike",
            "bike_detail",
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
            "accepted_at",
            "completed_at",
            "paid_at",
            "media",
            "estimate_items",
            "status_history",
            "distance_km",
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
            "accepted_at",
            "completed_at",
            "paid_at",
            "created_at",
            "updated_at",
        )


class BookingCreateSerializer(serializers.ModelSerializer):
    preferred_mechanic = serializers.IntegerField(required=False, allow_null=True, write_only=True)
    latitude = GpsCoordField(max_digits=9, decimal_places=6)
    longitude = GpsCoordField(max_digits=9, decimal_places=6)

    class Meta:
        model = Booking
        fields = (
            "bike",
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
            "customer_notes",
            "preferred_mechanic",
        )

    def validate(self, attrs):
        mode = attrs.get("service_mode", Booking.ServiceMode.PICKUP)
        attrs["requires_pickup"] = mode == Booking.ServiceMode.PICKUP
        if not attrs.get("is_immediate") and not attrs.get("scheduled_at"):
            raise serializers.ValidationError(
                {"scheduled_at": "Schedule date and time required when not immediate."}
            )
        return attrs

    def validate_bike(self, bike):
        request = self.context["request"]
        if bike.owner_id != request.user.id:
            raise serializers.ValidationError("Bike does not belong to you")
        return bike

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
        if not profile.is_online:
            raise serializers.ValidationError("Mechanic is offline")
        return profile

    def create(self, validated_data):
        preferred = validated_data.pop("preferred_mechanic", None)
        return BookingService.create_booking(
            customer=self.context["request"].user,
            bike=validated_data.pop("bike"),
            data=validated_data,
            preferred_mechanic=preferred,
        )


class StatusUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Booking.Status.choices)
    note = serializers.CharField(required=False, allow_blank=True)


class EstimateSerializer(serializers.Serializer):
    items = EstimateLineItemSerializer(many=True)
