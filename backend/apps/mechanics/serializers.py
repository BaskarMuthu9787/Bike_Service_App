from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.serializers import UserSerializer

from .models import MechanicProfile, ServiceCategory


class ServiceCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceCategory
        fields = (
            "id",
            "name",
            "code",
            "description",
            "base_price",
            "icon",
            "is_active",
            "estimated_minutes",
            "requires_pickup",
        )


class MechanicProfileSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    distance_km = serializers.FloatField(read_only=True, required=False)

    class Meta:
        model = MechanicProfile
        fields = (
            "id",
            "user",
            "experience_years",
            "bio",
            "specialties",
            "service_areas",
            "service_radius_km",
            "base_latitude",
            "base_longitude",
            "current_latitude",
            "current_longitude",
            "serves_bike",
            "serves_car",
            "requested_vehicle",
            "is_online",
            "location_updated_at",
            "approval_status",
            "rejection_reason",
            "aadhaar_number",
            "license_number",
            "document_id_proof",
            "document_address_proof",
            "rating_avg",
            "rating_count",
            "jobs_completed",
            "total_earnings",
            "upi_id",
            "upi_display_name",
            "distance_km",
            "created_at",
        )
        read_only_fields = (
            "id",
            # Changed through me/vehicles/, where an admin has to agree.
            "serves_bike",
            "serves_car",
            "requested_vehicle",
            "approval_status",
            "rejection_reason",
            "rating_avg",
            "rating_count",
            "jobs_completed",
            "total_earnings",
            "location_updated_at",
            "created_at",
        )


class MechanicPublicUserSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(read_only=True)

    class Meta:
        model = get_user_model()
        fields = ("id", "first_name", "last_name", "full_name", "avatar", "role")
        read_only_fields = fields


class MechanicPublicSerializer(serializers.ModelSerializer):
    """What customers may see. Identity papers, contacts, earnings and UPI ID stay private."""

    user = MechanicPublicUserSerializer(read_only=True)
    distance_km = serializers.FloatField(read_only=True, required=False)

    class Meta:
        model = MechanicProfile
        fields = (
            "id",
            "user",
            "experience_years",
            "bio",
            "specialties",
            "service_areas",
            "service_radius_km",
            "base_latitude",
            "base_longitude",
            "current_latitude",
            "current_longitude",
            "serves_bike",
            "serves_car",
            "is_online",
            "approval_status",
            "rating_avg",
            "rating_count",
            "jobs_completed",
            "distance_km",
            "created_at",
        )
        read_only_fields = fields

    def to_representation(self, obj):
        data = super().to_representation(obj)
        # An old GPS point would show the mechanic somewhere they no longer are.
        lat, lng = obj.position or (None, None)
        data["current_latitude"] = None if lat is None else str(lat)
        data["current_longitude"] = None if lng is None else str(lng)
        return data


class MechanicRegisterSerializer(serializers.Serializer):
    experience_years = serializers.IntegerField(min_value=0, max_value=50)
    bio = serializers.CharField(required=False, allow_blank=True)
    specialties = serializers.ListField(child=serializers.CharField(), required=False)
    service_areas = serializers.ListField(child=serializers.CharField(), required=False)
    service_radius_km = serializers.FloatField(required=False, default=10)
    base_latitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False)
    base_longitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False)
    aadhaar_number = serializers.CharField(required=False, allow_blank=True)
    license_number = serializers.CharField(required=False, allow_blank=True)
    serves_bike = serializers.BooleanField(required=False, default=True)
    serves_car = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if not (attrs["serves_bike"] or attrs["serves_car"]):
            raise serializers.ValidationError({"serves_car": "Choose bike, car or both"})
        return attrs


class VehiclesSerializer(serializers.Serializer):
    bike = serializers.BooleanField()
    car = serializers.BooleanField()


class AvailabilitySerializer(serializers.Serializer):
    is_online = serializers.BooleanField()


class LocationUpdateSerializer(serializers.Serializer):
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()

    def validate_latitude(self, value):
        if not -90 <= value <= 90:
            raise serializers.ValidationError("Latitude must be between -90 and 90.")
        return round(float(value), 6)

    def validate_longitude(self, value):
        if not -180 <= value <= 180:
            raise serializers.ValidationError("Longitude must be between -180 and 180.")
        return round(float(value), 6)


class ApprovalSerializer(serializers.Serializer):
    approve = serializers.BooleanField()
    reason = serializers.CharField(required=False, allow_blank=True)
