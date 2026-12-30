"""Workshop colleague roster — pickup service delegation only."""

from django.contrib.auth import get_user_model
from django.db import transaction
from apps.notifications.services import notify_user

from .models import MechanicProfile, MechanicWorkshopMember

User = get_user_model()


def get_workshop_context(user):
    """Return whether user is an independent owner, workshop owner, or colleague."""
    if not user.is_authenticated or user.role != User.Role.MECHANIC:
        return {"workshop_role": "none", "owner_profile_id": None, "owner_name": ""}
    member = (
        MechanicWorkshopMember.active.filter(member_user=user, is_active=True)
        .select_related("owner_profile", "owner_profile__user")
        .first()
    )
    if member:
        from apps.bookings.leg_assignments import colleague_leg_summary

        owner_user = member.owner_profile.user
        return {
            "workshop_role": "colleague",
            "owner_profile_id": member.owner_profile_id,
            "owner_name": owner_user.full_name,
            "member_id": member.id,
            "available_for_runs": member.available_for_runs,
            "leg_summary": colleague_leg_summary(user),
        }
    try:
        profile = user.mechanic_profile
    except MechanicProfile.DoesNotExist:
        return {"workshop_role": "none", "owner_profile_id": None, "owner_name": ""}
    team_qs = MechanicWorkshopMember.active.filter(owner_profile=profile, is_active=True)
    assignable = team_qs.filter(available_for_runs=True).count()
    return {
        "workshop_role": "owner",
        "owner_profile_id": profile.id,
        "owner_name": user.full_name,
        "member_id": None,
        "has_workshop_team": team_qs.exists(),
        "assignable_colleagues_count": assignable,
    }


def is_workshop_colleague(user) -> bool:
    if not user.is_authenticated:
        return False
    return MechanicWorkshopMember.active.filter(member_user=user, is_active=True).exists()


def owner_profile_for_user(user):
    try:
        return user.mechanic_profile
    except MechanicProfile.DoesNotExist:
        return None


@transaction.atomic
def create_workshop_member(
    owner_user, *, display_name: str, phone: str, email: str = "", password: str = ""
):
    owner = owner_profile_for_user(owner_user)
    if not owner:
        raise ValueError("Mechanic profile required")
    if is_workshop_colleague(owner_user):
        raise ValueError("Colleagues cannot manage a workshop team")
    email_norm = User.objects.normalize_email(email) if email else None
    if not phone and not email_norm:
        raise ValueError("Phone or email required")
    member_user = None
    if email_norm:
        member_user = User.objects.filter(email=email_norm).first()
    if not member_user and phone:
        member_user = User.objects.filter(phone=phone).first()
    if member_user:
        # Only someone this workshop already added may be added again. Anyone else's account
        # (its password, profile and location) is theirs, not the workshop owner's.
        if not MechanicWorkshopMember.active.filter(
            member_user=member_user, owner_profile=owner
        ).exists():
            raise ValueError(
                "This phone or email already has an account. "
                "Use a phone and email that are not registered yet."
            )
    else:
        if not password:
            raise ValueError("Set a first password for this colleague")
        member_user = User(
            email=email_norm,
            phone=phone or None,
            role=User.Role.MECHANIC,
            is_verified=True,
            first_name=display_name.split()[0] if display_name else "Colleague",
            last_name=" ".join(display_name.split()[1:]) if display_name and len(display_name.split()) > 1 else "",
            city=owner_user.city or "Chennai",
        )
        member_user.set_password(password)
        member_user.save()
    MechanicProfile.objects.update_or_create(
        user=member_user,
        defaults={
            "experience_years": 1,
            "bio": f"Workshop colleague — {owner.user.full_name}",
            "service_areas": owner.service_areas or ["Chennai"],
            "service_radius_km": owner.service_radius_km,
            "base_latitude": owner.base_latitude,
            "base_longitude": owner.base_longitude,
            "is_online": False,
            "approval_status": MechanicProfile.ApprovalStatus.APPROVED,
            "serves_bike": owner.serves_bike,
            "serves_car": owner.serves_car,
        },
    )
    member, created = MechanicWorkshopMember.objects.update_or_create(
        owner_profile=owner,
        member_user=member_user,
        defaults={
            "display_name": display_name,
            "phone": phone or member_user.phone or "",
            "is_active": True,
        },
    )
    if created:
        notify_user(
            member_user,
            title="Workshop team invite",
            body=f"You were added to {owner.user.full_name}'s workshop team.",
            data={"owner_profile_id": owner.id},
        )
    return member