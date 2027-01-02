from django.contrib.auth import authenticate, get_user_model
from rest_framework import serializers

from .services import AuthService, user_for_login_identifier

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
            "preferred_vertical",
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
    # Never an admin. Each of the others still needs an admin's approval before it can work.
    role = serializers.ChoiceField(
        choices=["customer", "mechanic", "shop_owner", "car_showroom"], default="customer"
    )

    def validate_phone(self, value):
        if value and User.objects.filter(phone=value).exists():
            raise serializers.ValidationError("Phone already registered")
        return value

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Email already registered")
        return value.lower()

    def create(self, validated_data):
        return AuthService.register_customer(**validated_data)


class LoginSerializer(serializers.Serializer):
    # Request key stays `email` for API compatibility; value may be email or phone.
    email = serializers.CharField(label="Email or phone")
    password = serializers.CharField(write_only=True)

    def validate_email(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Email or phone required")
        if "@" in value:
            normalized = User.objects.normalize_email(value)
            local, _, domain = normalized.rpartition("@")
            if not local or not domain or "." not in domain:
                raise serializers.ValidationError("Enter a valid email address")
            return normalized
        from .services import normalize_phone_digits

        if len(normalize_phone_digits(value)) != 10:
            raise serializers.ValidationError("Enter a valid email or 10-digit phone number")
        return value

    def validate(self, attrs):
        ident = attrs["email"]
        password = attrs["password"]
        user = None
        if "@" in ident:
            user = authenticate(username=ident, password=password)
        if not user:
            user = user_for_login_identifier(ident)
            if not user or not user.check_password(password):
                raise serializers.ValidationError("Invalid credentials")
        if not user.is_active:
            raise serializers.ValidationError("Account disabled")
        attrs["user"] = user
        return attrs


class OTPRequestSerializer(serializers.Serializer):
    phone = serializers.RegexField(regex=r"^(\+91|91)?\d{10}$")
    purpose = serializers.ChoiceField(
        choices=["login", "register", "reset"],
        default="login",
    )


class OTPVerifySerializer(serializers.Serializer):
    phone = serializers.RegexField(regex=r"^(\+91|91)?\d{10}$")
    otp = serializers.CharField(min_length=4, max_length=8)
    purpose = serializers.ChoiceField(choices=["login", "register", "reset"], default="login")
    first_name = serializers.CharField(required=False, allow_blank=True)
    role = serializers.ChoiceField(
        choices=["customer", "mechanic", "shop_owner"],
        default="customer",
        required=False,
    )
