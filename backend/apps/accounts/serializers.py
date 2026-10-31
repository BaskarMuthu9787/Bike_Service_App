from django.contrib.auth import authenticate, get_user_model
from rest_framework import serializers

from .services import AuthService

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(read_only=True)

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "phone",
            "first_name",
            "last_name",
            "full_name",
            "role",
            "avatar",
            "is_verified",
            "address_line",
            "city",
            "state",
            "pincode",
            "latitude",
            "longitude",
            "fcm_token",
            "created_at",
        )
        read_only_fields = ("id", "role", "is_verified", "created_at")


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(min_length=8, write_only=True)
    first_name = serializers.CharField(max_length=100)
    last_name = serializers.CharField(max_length=100, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=15, required=False, allow_blank=True)

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Email already registered")
        return value.lower()

    def create(self, validated_data):
        return AuthService.register_customer(**validated_data)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = authenticate(
            username=attrs["email"].lower(),
            password=attrs["password"],
        )
        if not user:
            # AbstractBaseUser with email as USERNAME_FIELD — use custom auth
            try:
                user = User.objects.get(email__iexact=attrs["email"])
            except User.DoesNotExist:
                raise serializers.ValidationError("Invalid credentials")
            if not user.check_password(attrs["password"]):
                raise serializers.ValidationError("Invalid credentials")
        if not user.is_active:
            raise serializers.ValidationError("Account disabled")
        attrs["user"] = user
        return attrs


class OTPRequestSerializer(serializers.Serializer):
    phone = serializers.RegexField(regex=r"^\+?91?\d{10}$")
    purpose = serializers.ChoiceField(
        choices=["login", "register", "reset"],
        default="login",
    )


class OTPVerifySerializer(serializers.Serializer):
    phone = serializers.RegexField(regex=r"^\+?91?\d{10}$")
    otp = serializers.CharField(min_length=4, max_length=8)
    purpose = serializers.ChoiceField(choices=["login", "register", "reset"], default="login")
    first_name = serializers.CharField(required=False, allow_blank=True)
    role = serializers.ChoiceField(
        choices=["customer", "mechanic", "shop_owner"],
        default="customer",
        required=False,
    )
