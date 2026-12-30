from decimal import Decimal

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("bookings", "0010_return_workshop_delivery_statuses"),
    ]

    operations = [
        migrations.AddField(
            model_name="bookinglegassignment",
            name="payout_amount",
            field=models.DecimalField(
                decimal_places=2,
                default=Decimal("0"),
                help_text="Runner share credited when the leg is completed.",
                max_digits=10,
            ),
        ),
    ]