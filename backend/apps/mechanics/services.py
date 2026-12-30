from math import asin, cos, radians, sin, sqrt

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone

from .models import MechanicProfile, MechanicWorkshopMember

User = get_user_model()


def haversine_km(lat1, lon1, lat2, lon2) -> float:
    lat1, lon1, lat2, lon2 = map(float, (lat1, lon1, lat2, lon2))
    r = 6371
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 2 * r * asin(sqrt(a))


class MechanicService:
    @staticmethod
    def register_mechanic(user: User, **profile_data) -> MechanicProfile:
        user.role = User.Role.MECHANIC
        user.save(update_fields=["role"])
        profile, _ = MechanicProfile.objects.update_or_create(
            user=user,
            defaults={**profile_data, "created_by": user},
        )
        return profile

    @staticmethod
    def set_availability(profile: MechanicProfile, is_online: bool) -> MechanicProfile:
        if profile.approval_status != MechanicProfile.ApprovalStatus.APPROVED:
            raise ValueError("Mechanic must be approved before going online")
        profile.is_online = is_online
        profile.last_seen_at = timezone.now()
        profile.save(update_fields=["is_online", "last_seen_at", "updated_at"])
        return profile

    @staticmethod
    def heartbeat(profile: MechanicProfile) -> None:
        """The mechanic's app is open."""
        MechanicProfile.objects.filter(pk=profile.pk).update(last_seen_at=timezone.now())

    @staticmethod
    def update_location(profile: MechanicProfile, lat, lng) -> MechanicProfile:
        profile.current_latitude = lat
        profile.current_longitude = lng
        profile.last_seen_at = profile.location_updated_at = timezone.now()
        profile.save(
            update_fields=[
                "current_latitude",
                "current_longitude",
                "last_seen_at",
                "location_updated_at",
                "updated_at",
            ]
        )
        return profile

    @staticmethod
    def nearby_mechanics(lat, lng, radius_km=None, service_mode="pickup", vertical="bike"):
        radius_km = radius_km or settings.DEFAULT_SEARCH_RADIUS_KM
        qs = MechanicProfile.active.filter(
            is_online=True,
            last_seen_at__gte=MechanicProfile.presence_cutoff(),
            approval_status=MechanicProfile.ApprovalStatus.APPROVED,
        ).exclude(
            # Colleagues only do runs for their workshop; customers book the workshop.
            user__in=MechanicWorkshopMember.active.filter(is_active=True).values("member_user")
        ).select_related("user")
        if vertical == "car":
            qs = qs.filter(serves_car=True)
        else:
            qs = qs.filter(serves_bike=True)
        workshop = service_mode == "workshop_visit"
        results = []
        for m in qs:
            if workshop:
                if not m.base_latitude or not m.base_longitude:
                    continue
                dist = haversine_km(lat, lng, m.base_latitude, m.base_longitude)
            else:
                position = m.position
                if not position:
                    continue
                dist = haversine_km(lat, lng, *position)
            if dist <= min(radius_km, m.service_radius_km):
                results.append((m, dist))
        results.sort(key=lambda x: (x[1], -float(x[0].rating_avg)))
        return results

    @staticmethod
    def approve(profile: MechanicProfile, admin_user, approve=True, reason="") -> MechanicProfile:
        if approve:
            profile.approval_status = MechanicProfile.ApprovalStatus.APPROVED
            profile.rejection_reason = ""
            profile.user.is_verified = True
            profile.user.save(update_fields=["is_verified"])
        else:
            profile.approval_status = MechanicProfile.ApprovalStatus.REJECTED
            profile.rejection_reason = reason
            profile.is_online = False
        profile.updated_by = admin_user
        profile.save()
        return profile
