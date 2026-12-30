from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("bookings", "0008_rename_bookings_bo_booking_3c2a1f_idx_bookings_bo_booking_56072b_idx_and_more"),
    ]

    operations = [
        migrations.AlterField(
            model_name="booking",
            name="status",
            field=models.CharField(
                choices=[
                    ("requested", "Requested"),
                    ("accepted", "Accepted"),
                    ("on_the_way", "On The Way"),
                    ("vehicle_picked_up", "Vehicle Picked Up"),
                    ("on_the_way_to_workshop", "On the way to workshop"),
                    ("in_service", "In Service"),
                    ("waiting_approval", "Waiting for Customer Approval"),
                    ("completed", "Completed"),
                    ("payment_pending", "Payment Pending"),
                    ("paid", "Paid"),
                    ("return_on_the_way", "Return delivery on the way"),
                    ("closed", "Closed"),
                    ("rejected", "Rejected"),
                    ("cancelled", "Cancelled"),
                ],
                db_index=True,
                default="requested",
                max_length=30,
            ),
        ),
    ]