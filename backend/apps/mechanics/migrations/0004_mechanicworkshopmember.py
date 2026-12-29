# Generated manually for workshop colleague feature

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("mechanics", "0003_vertical_bike_car"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="MechanicWorkshopMember",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("is_deleted", models.BooleanField(db_index=True, default=False)),
                ("deleted_at", models.DateTimeField(blank=True, null=True)),
                ("display_name", models.CharField(max_length=120)),
                ("phone", models.CharField(blank=True, max_length=15)),
                ("is_active", models.BooleanField(db_index=True, default=True)),
                (
                    "member_user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="workshop_memberships",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "owner_profile",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="workshop_members",
                        to="mechanics.mechanicprofile",
                    ),
                ),
            ],
            options={
                "indexes": [
                    models.Index(fields=["owner_profile", "is_active"], name="mechanics_m_owner_p_6e8e0a_idx"),
                    models.Index(fields=["member_user", "is_active"], name="mechanics_m_member__0b7f2d_idx"),
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("owner_profile", "member_user"),
                        name="uniq_workshop_member_per_owner",
                    ),
                ],
            },
        ),
    ]