from rest_framework import serializers

from .models import Car


class CarSerializer(serializers.ModelSerializer):
    class Meta:
        model = Car
        fields = (
            "id",
            "brand",
            "model",
            "variant",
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