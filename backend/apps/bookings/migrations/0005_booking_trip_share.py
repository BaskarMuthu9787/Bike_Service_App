from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("bookings", "0004_booking_logistics"),
    ]

    operations = [
        migrations.AddField(
            model_name="booking",
            name="trip_share_url",
            field=models.URLField(blank=True, max_length=512),
        ),
        migrations.AddField(
            model_name="booking",
            name="trip_share_updated_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="booking",
            name="trip_share_leg",
            field=models.CharField(
                blank=True,
                choices=[("pickup", "Pickup leg"), ("return", "Return leg")],
                default="",
                max_length=20,
            ),
        ),
    ]