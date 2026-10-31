from rest_framework import serializers

from .models import Bike


class BikeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Bike
        fields = (
            "id",
            "brand",
            "model",
            "year",
            "registration_number",
            "color",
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
        bike = Bike.objects.create(owner=user, created_by=user, **validated_data)
        if bike.is_primary:
            Bike.objects.filter(owner=user).exclude(pk=bike.pk).update(is_primary=False)
        return bike

    def update(self, instance, validated_data):
        bike = super().update(instance, validated_data)
        if bike.is_primary:
            Bike.objects.filter(owner=bike.owner).exclude(pk=bike.pk).update(is_primary=False)
        return bike
