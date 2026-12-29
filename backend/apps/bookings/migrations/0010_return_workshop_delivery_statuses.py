from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("bookings", "0009_booking_on_the_way_to_workshop_status"),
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
                    ("return_from_workshop", "Collecting from workshop"),
                    ("return_on_the_way", "Return delivery on the way"),
                    ("return_delivered", "Handed over to customer"),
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