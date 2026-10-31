from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

User = get_user_model()


class Command(BaseCommand):
    help = "Create platform super admin (full monitoring dashboard login)."

    def handle(self, *args, **options):
        user, created = User.objects.get_or_create(
            email="superadmin@bikeservice.chennai",
            defaults={
                "role": User.Role.SUPER_ADMIN,
                "is_staff": True,
                "is_superuser": False,
                "is_verified": True,
                "first_name": "Platform",
                "last_name": "Supervisor",
                "phone": "9000000099",
            },
        )
        user.role = User.Role.SUPER_ADMIN
        user.is_verified = True
        if created or not user.check_password("SuperAdmin@12345"):
            user.set_password("SuperAdmin@12345")
        user.save()
        self.stdout.write(
            self.style.SUCCESS(
                "Super admin ready: superadmin@bikeservice.chennai / SuperAdmin@12345"
            )
        )
