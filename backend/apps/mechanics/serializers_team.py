from rest_framework import serializers

from .models import MechanicWorkshopMember


class MechanicWorkshopMemberSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="member_user.email", read_only=True)

    class Meta:
        model = MechanicWorkshopMember
        fields = (
            "id",
            "display_name",
            "phone",
            "is_active",
            "available_for_runs",
            "member_user_id",
            "email",
            "created_at",
        )
        read_only_fields = ("id", "member_user_id", "email", "created_at")


class CreateWorkshopMemberSerializer(serializers.Serializer):
    display_name = serializers.CharField(max_length=120)
    phone = serializers.CharField(max_length=15)
    email = serializers.EmailField(required=False, allow_blank=True)
    password = serializers.CharField(required=False, allow_blank=True, min_length=8, max_length=128)