"""Demo workshop colleague under Suresh (mechanic@demo.com)."""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.mechanics.models import MechanicProfile, MechanicWorkshopMember
from apps.mechanics.workshop_team import create_workshop_member

User = get_user_model()


class Command(BaseCommand):
    help = "Seed a demo colleague linked to mechanic@demo.com for pickup leg tests"

    def handle(self, *args, **options):
        owner = User.objects.filter(email="mechanic@demo.com").first()
        if not owner:
            self.stderr.write("Run seed_data first — mechanic@demo.com missing")
            return
        try:
            member = create_workshop_member(
                owner,
                display_name="Ravi Kumar",
                phone="9876543220",
                email="colleague@demo.com",
                password="Colleague@123",
            )
        except ValueError as exc:
            existing = MechanicWorkshopMember.active.filter(
                owner_profile=owner.mechanic_profile,
                member_user__email="colleague@demo.com",
            ).first()
            if existing:
                self.stdout.write(self.style.SUCCESS("Colleague already seeded (colleague@demo.com)"))
                return
            raise exc from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"Colleague {member.display_name} — login colleague@demo.com / Colleague@123"
            )
        )