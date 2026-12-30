from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("bookings", "0015_reject_timeout_rebook"),
    ]

    operations = [
        migrations.AddField(
            model_name="booking",
            name="cancellation_fee",
            field=models.DecimalField(decimal_places=2, default=0, max_digits=10),
        ),
        migrations.AddField(
            model_name="booking",
            name="cancellation_return_pending",
            field=models.BooleanField(db_index=True, default=False),
        ),
    ]
