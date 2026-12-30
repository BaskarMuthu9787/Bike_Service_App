from decimal import Decimal

from django.db import migrations
from django.db.models import F

HELD = ("captured", "partially_refunded", "refunded")


def count_advances(apps, schema_editor):
    """Until now only final payments were added to a workshop's earnings."""
    Booking = apps.get_model("bookings", "Booking")
    MechanicProfile = apps.get_model("mechanics", "MechanicProfile")
    rows = Booking.objects.filter(
        mechanic__isnull=False, payments__status__in=HELD, payments__is_deleted=False
    ).distinct()
    for booking in rows.prefetch_related("payments"):
        payments = [p for p in booking.payments.all() if p.status in HELD and not p.is_deleted]
        held = sum((p.amount - p.refund_amount for p in payments), Decimal("0"))
        counted = sum((p.amount for p in payments if p.purpose != "advance"), Decimal("0"))
        if booking.paid_at:
            earned = held
        elif (
            booking.status == "cancelled"
            and booking.accepted_at
            and booking.cancelled_by_id == booking.customer_id
        ):
            earned = min(held, booking.total_amount)
        else:
            earned = Decimal("0")
        Booking.objects.filter(pk=booking.pk).update(workshop_earned=earned)
        if booking.paid_at and not counted:
            continue  # demo data: this job never reached the total
        MechanicProfile.objects.filter(pk=booking.mechanic_id).update(
            total_earnings=F("total_earnings") + earned - counted
        )


class Migration(migrations.Migration):
    dependencies = [
        ("payments", "0004_refund_escalation"),
        ("bookings", "0019_booking_workshop_earned"),
        ("mechanics", "0008_mechanic_presence"),
    ]

    operations = [migrations.RunPython(count_advances, migrations.RunPython.noop)]
