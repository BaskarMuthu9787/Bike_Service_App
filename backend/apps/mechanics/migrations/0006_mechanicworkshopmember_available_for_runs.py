from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("mechanics", "0005_mechanicworkshopmember_audit_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="mechanicworkshopmember",
            name="available_for_runs",
            field=models.BooleanField(
                default=True,
                db_index=True,
                help_text="When false, owner should not assign new pickup/return legs (e.g. off today).",
            ),
        ),
    ]