"""Vehicle handover proof: photos, odometer, fuel level and a customer OTP."""

from __future__ import annotations

import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from .media_limits import _classify, validate_booking_media_files
from .models import Booking, BookingMedia, HandoverRecord

MAX_OTP_ATTEMPTS = 5
RESEND_COOLDOWN = timedelta(seconds=30)

# status the vehicle is in now -> (leg, status that needs the proof)
HANDOVER_STEPS = {
    Booking.Status.ON_THE_WAY: (HandoverRecord.Leg.PICKUP, Booking.Status.VEHICLE_PICKED_UP),
    Booking.Status.RETURN_ON_THE_WAY: (HandoverRecord.Leg.RETURN, Booking.Status.RETURN_DELIVERED),
}


def handover_step(booking: Booking):
    """(leg, gated status) for the handover due now, or None."""
    if booking.service_mode != Booking.ServiceMode.PICKUP:
        return None
    return HANDOVER_STEPS.get(booking.status)


def assert_handover_done(booking: Booking, new_status: str) -> None:
    step = handover_step(booking)
    if not step or step[1] != new_status:
        return
    if not booking.handovers.filter(
        leg=step[0], verified_at__isnull=False, is_deleted=False
    ).exists():
        raise ValueError(
            "Complete the handover first: photos, odometer, fuel level and the customer OTP."
        )


def _hash_otp(record: HandoverRecord, otp: str) -> str:
    return salted_hmac(f"handover-{record.pk}", otp, algorithm="sha256").hexdigest()


def _send_otp(record: HandoverRecord) -> None:
    from apps.notifications.services import notify_user

    booking = record.booking
    minutes = max(int(settings.HANDOVER_OTP_EXPIRY_MINUTES), 1)
    otp = f"{secrets.randbelow(10**6):06d}"
    now = timezone.now()
    record.otp_hash = _hash_otp(record, otp)
    record.otp_sent_at = now
    record.otp_expires_at = now + timedelta(minutes=minutes)
    record.otp_attempts = 0
    record.save(
        update_fields=["otp_hash", "otp_sent_at", "otp_expires_at", "otp_attempts", "updated_at"]
    )
    action = "collecting" if record.leg == HandoverRecord.Leg.PICKUP else "returning"
    notify_user(
        booking.customer,
        title=f"Handover OTP: {otp}",
        body=(
            f"{booking.booking_number}: give {otp} to the person {action} your vehicle, only when "
            f"they are with you. Odometer {record.odometer_km} km, fuel "
            f"{record.get_fuel_level_display()}. Valid for {minutes} minutes."
        ),
        data={
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "event": "handover_otp",
            "screen": "booking",
        },
    )
    from .services import BookingService

    # Refreshes the customer's open booking page so the OTP alert shows at once.
    transaction.on_commit(lambda: BookingService.broadcast_status(booking))


def _current_step(booking: Booking):
    step = handover_step(booking)
    if not step:
        raise ValueError("No vehicle handover is due at this step")
    return step


@transaction.atomic
def submit_handover(
    booking: Booking, user, *, photos: list, odometer_km: int, fuel_level: str
) -> HandoverRecord:
    leg, _ = _current_step(booking)
    minimum = int(settings.HANDOVER_MIN_PHOTOS)
    if len(photos) < minimum:
        raise ValueError(f"Add at least {minimum} photos of the vehicle")
    if any(_classify(photo) != "image" for photo in photos):
        raise ValueError("Handover proof must be photos")
    validate_booking_media_files(photos)

    record = HandoverRecord.objects.select_for_update().filter(booking=booking, leg=leg).first()
    if record and record.verified_at:
        raise ValueError("This handover is already verified")
    if record is None:
        record = HandoverRecord(booking=booking, leg=leg, created_by=user)
    record.odometer_km = odometer_km
    record.fuel_level = fuel_level
    record.updated_by = user
    record.save()
    # A corrected submission replaces the earlier unverified photos.
    record.photos.filter(is_deleted=False).update(is_deleted=True)
    for photo in photos:
        BookingMedia.objects.create(
            booking=booking,
            handover=record,
            file=photo,
            media_type=BookingMedia.MediaType.HANDOVER,
            caption=f"{record.get_leg_display()} handover",
            created_by=user,
        )
    _send_otp(record)
    return record


def _open_record(booking: Booking) -> HandoverRecord:
    leg, _ = _current_step(booking)
    record = HandoverRecord.objects.select_for_update().filter(booking=booking, leg=leg).first()
    if not record:
        raise ValueError("Submit the photos, odometer and fuel level first")
    if record.verified_at:
        raise ValueError("This handover is already verified")
    return record


@transaction.atomic
def resend_handover_otp(booking: Booking) -> HandoverRecord:
    record = _open_record(booking)
    if record.otp_sent_at and timezone.now() - record.otp_sent_at < RESEND_COOLDOWN:
        raise ValueError("Wait 30 seconds before sending another OTP")
    _send_otp(record)
    return record


def verify_handover_otp(booking: Booking, user, otp: str) -> HandoverRecord:
    # The attempt counter must survive a wrong code, so the error is raised after the commit.
    error = None
    with transaction.atomic():
        record = _open_record(booking)
        if record.otp_attempts >= MAX_OTP_ATTEMPTS:
            error = "Too many wrong codes. Send a new OTP."
        elif timezone.now() >= record.otp_expires_at:
            error = "The OTP has expired. Send a new one."
        elif not constant_time_compare(record.otp_hash, _hash_otp(record, (otp or "").strip())):
            record.otp_attempts += 1
            record.save(update_fields=["otp_attempts", "updated_at"])
            error = "Wrong OTP"
        else:
            record.verified_at = timezone.now()
            record.verified_by = user
            record.otp_hash = ""
            record.save(update_fields=["verified_at", "verified_by", "otp_hash", "updated_at"])
    if error:
        raise ValueError(error)
    return record
