from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("bookings", "0012_leg_assignment_payout_paid"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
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
                    ("awaiting_repair_approval", "Awaiting repair approval"),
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
        migrations.CreateModel(
            name="BookingRepairOption",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_deleted", models.BooleanField(db_index=True, default=False)),
                ("deleted_at", models.DateTimeField(blank=True, null=True)),
                (
                    "work_type",
                    models.CharField(
                        choices=[
                            ("oil_change", "Engine oil change"),
                            ("chain_sprocket", "Chain & sprocket kit"),
                            ("brake_shoes", "Brake shoes / pads"),
                            ("clutch_plates", "Clutch plate set"),
                            ("oil_filter", "Oil filter / drum service"),
                            ("air_filter", "Air filter"),
                            ("spark_plug", "Spark plug"),
                            ("battery", "Battery"),
                            ("custom", "Other"),
                        ],
                        max_length=40,
                    ),
                ),
                ("description", models.CharField(blank=True, max_length=255)),
                ("labour_amount", models.DecimalField(decimal_places=2, default=0, max_digits=10)),
                ("parts_amount", models.DecimalField(decimal_places=2, default=0, max_digits=10)),
                (
                    "customer_decision",
                    models.CharField(
                        choices=[
                            ("pending", "Pending"),
                            ("approved", "Approved"),
                            ("deferred", "Deferred"),
                        ],
                        db_index=True,
                        default="pending",
                        max_length=20,
                    ),
                ),
                ("decided_at", models.DateTimeField(blank=True, null=True)),
                (
                    "booking",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="repair_options",
                        to="bookings.booking",
                    ),
                ),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="%(class)s_created",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "decided_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="repair_options_decided",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "updated_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="%(class)s_updated",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "indexes": [
                    models.Index(
                        fields=["booking", "customer_decision"],
                        name="bookings_br_bk_dec_idx",
                    )
                ],
            },
        ),
    ]