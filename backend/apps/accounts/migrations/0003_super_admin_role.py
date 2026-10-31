from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0002_shop_owner_portal"),
    ]

    operations = [
        migrations.AlterField(
            model_name="user",
            name="role",
            field=models.CharField(
                choices=[
                    ("customer", "Customer"),
                    ("mechanic", "Mechanic"),
                    ("shop_owner", "Shop Owner"),
                    ("admin", "Admin"),
                    ("super_admin", "Super Admin"),
                ],
                db_index=True,
                default="customer",
                max_length=20,
            ),
        ),
    ]
