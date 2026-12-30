from django.db import migrations

RUN_STATUSES = {
    "pickup_inbound": ("accepted", "on_the_way", "vehicle_picked_up", "on_the_way_to_workshop"),
    "return_outbound": ("paid", "return_from_workshop", "return_on_the_way"),
}


def close_finished_runs(apps, schema_editor):
    """Old runs left open after their stage still showed the customer's phone to the colleague."""
    Leg = apps.get_model("bookings", "BookingLegAssignment")
    for leg, statuses in RUN_STATUSES.items():
        Leg.objects.filter(leg=leg, status__in=("pending", "active")).exclude(
            booking__status__in=statuses
        ).update(status="cancelled")


def correct_unpaid_cancellations(apps, schema_editor):
    """Cancelled before pickup and nothing paid: only the fee is owed, not the trip or tax."""
    Booking = apps.get_model("bookings", "Booking")
    rows = Booking.objects.filter(
        status="cancelled", advance_paid=0, estimate_items__description="Cancellation fee"
    ).exclude(status_history__to_status__in=("vehicle_picked_up", "in_service"))
    for booking in rows.distinct():
        booking.pickup_fee = booking.gst_amount = booking.platform_fee = 0
        booking.total_amount = booking.cancellation_fee
        booking.save(update_fields=["pickup_fee", "gst_amount", "platform_fee", "total_amount"])


class Migration(migrations.Migration):
    dependencies = [("bookings", "0017_workflow_steps_4_to_8")]

    operations = [
        migrations.RunPython(close_finished_runs, migrations.RunPython.noop),
        migrations.RunPython(correct_unpaid_cancellations, migrations.RunPython.noop),
    ]
