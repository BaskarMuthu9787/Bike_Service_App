import hashlib
import logging
import random
import re
import string

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from datetime import timedelta

from rest_framework_simplejwt.tokens import RefreshToken

from .models import OTPVerification

User = get_user_model()
logger = logging.getLogger(__name__)


def hash_otp(otp: str) -> str:
    return hashlib.sha256(otp.encode()).hexdigest()


def generate_otp(length: int | None = None) -> str:
    length = length or settings.OTP_LENGTH
    return "".join(random.choices(string.digits, k=length))


def normalize_phone_digits(phone: str) -> str:
    """Last 10 digits for matching stored Indian numbers (+91, 0 prefix, etc.)."""
    digits = re.sub(r"\D", "", phone or "")
    return digits[-10:] if len(digits) >= 10 else digits


def user_for_login_identifier(identifier: str) -> User | None:
    identifier = (identifier or "").strip()
    if not identifier:
        return None
    if "@" in identifier:
        email = User.objects.normalize_email(identifier)
        return User.objects.filter(email__iexact=email).first()
    tail = normalize_phone_digits(identifier)
    if len(tail) != 10:
        return None
    return User.objects.filter(phone__endswith=tail).first()


class AuthService:
    @staticmethod
    def issue_tokens(user: User) -> dict:
        refresh = RefreshToken.for_user(user)
        return {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
            "user": user,
        }

    @staticmethod
    def send_otp(phone: str, purpose: str = OTPVerification.Purpose.LOGIN, email: str = "") -> str:
        otp = generate_otp()
        OTPVerification.objects.filter(phone=phone, purpose=purpose, is_used=False).update(is_used=True)
        OTPVerification.objects.create(
            phone=phone,
            email=email,
            otp_hash=hash_otp(otp),
            purpose=purpose,
            expires_at=timezone.now() + timedelta(minutes=settings.OTP_EXPIRY_MINUTES),
        )
        # Production: integrate MSG91 / Twilio. Local: log to console.
        if settings.SMS_PROVIDER == "console":
            logger.info("OTP for %s (%s): %s", phone, purpose, otp)
            print(f"[OTP] {phone} => {otp}")
        return otp if settings.DEBUG else ""

    @staticmethod
    def verify_otp(phone: str, otp: str, purpose: str = OTPVerification.Purpose.LOGIN) -> bool:
        record = (
            OTPVerification.objects.filter(phone=phone, purpose=purpose, is_used=False)
            .order_by("-created_at")
            .first()
        )
        if not record or record.is_expired:
            return False
        record.attempts += 1
        record.save(update_fields=["attempts"])
        if record.attempts > 5:
            record.is_used = True
            record.save(update_fields=["is_used"])
            return False
        if record.otp_hash != hash_otp(otp):
            return False
        record.is_used = True
        record.save(update_fields=["is_used"])
        return True

    @staticmethod
    def register_customer(
        *,
        email: str,
        password: str,
        first_name: str,
        last_name: str = "",
        phone: str = "",
        role: str = User.Role.CUSTOMER,
    ) -> User:
        return User.objects.create_user(
            email=email,
            phone=phone or None,
            password=password,
            first_name=first_name,
            last_name=last_name,
            role=role,
            is_verified=True,
        )

    @staticmethod
    def get_or_create_by_phone(phone: str, role: str = User.Role.CUSTOMER) -> tuple[User, bool]:
        user = User.objects.filter(phone=phone).first()
        if user:
            return user, False
        user = User.objects.create_user(
            phone=phone,
            email=None,
            role=role,
            is_verified=True,
        )
        return user, True
