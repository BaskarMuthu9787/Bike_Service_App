import re

from rest_framework import serializers

from .models import Car


def clean_vin(value: str) -> str:
    """17 letters and digits. I, O and Q are never used, so they are typing mistakes."""
    vin = re.sub(r"[\s-]", "", value or "").upper()
    if vin and not re.fullmatch(r"[A-HJ-NPR-Z0-9]{17}", vin):
        raise serializers.ValidationError(
            "A chassis number has 17 letters and digits, without I, O or Q. It is printed on the RC."
        )
    return vin


class CarSerializer(serializers.ModelSerializer):
    class Meta:
        model = Car
        fields = (
            "id",
            "brand",
            "model",
            "variant",
            "vin",
            "year",
            "registration_number",
            "color",
            "segment",
            "fuel_type",
            "odometer_km",
            "photo",
            "is_primary",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    vin = serializers.CharField(required=False, allow_blank=True, max_length=40)

    def validate_vin(self, value):
        return clean_vin(value)

    def create(self, validated_data):
        user = self.context["request"].user
        car = Car.objects.create(owner=user, created_by=user, **validated_data)
        if car.is_primary:
            Car.objects.filter(owner=user).exclude(pk=car.pk).update(is_primary=False)
        return car

    def update(self, instance, validated_data):
        car = super().update(instance, validated_data)
        if car.is_primary:
            Car.objects.filter(owner=car.owner).exclude(pk=car.pk).update(is_primary=False)
        return car