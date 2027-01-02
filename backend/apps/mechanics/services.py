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
        if MechanicProfile.objects.filter(
            user=user, approval_status=MechanicProfile.ApprovalStatus.APPROVED
        ).exists():
            # Registering again must not skip the admin's check. See set_vehicles.
            profile_data.pop("serves_bike", None)
            profile_data.pop("serves_car", None)
        profile, _ = MechanicProfile.objects.update_or_create(
            user=user,
            defaults={**profile_data, "created_by": user},
        )
        return profile

    @staticmethod
    def set_vehicles(profile: MechanicProfile, *, bike: bool, car: bool) -> MechanicProfile:
        """Stopping one kind is at once. Once approved, starting a new kind waits for an admin."""
        if not (bike or car):
            raise ValueError("Choose bike, car or both")
        approved = profile.approval_status == MechanicProfile.ApprovalStatus.APPROVED
        profile.requested_vehicle = ""
        if approved and ((bike and not profile.serves_bike) or (car and not profile.serves_car)):
            wanted = "car" if car and not profile.serves_car else "bike"
            if (wanted == "car" and not bike) or (wanted == "bike" and not car):
                raise ValueError("Keep your present work until the admin approves the new one")
            profile.requested_vehicle = wanted
        else:
            profile.serves_bike, profile.serves_car = bike, car
        profile.save(update_fields=["serves_bike", "serves_car", "requested_vehicle", "updated_at"])
        if profile.requested_vehicle:
            from apps.notifications.services import notify_admins

            notify_admins(
                title=f"Mechanic wants to repair {profile.requested_vehicle}s",
                body=f"{profile.user.full_name or profile.user.email} asked to start {profile.requested_vehicle} service.",
                data={"event": "vehicle_requested", "screen": "mechanics"},
            )
        return profile

    @staticmethod
    def decide_vehicle(profile: MechanicProfile, admin_user, approve: bool) -> MechanicProfile:
        wanted = profile.requested_vehicle
        if not wanted:
            raise ValueError("This mechanic has no open request")
        if approve:
            setattr(profile, f"serves_{wanted}", True)
        profile.requested_vehicle = ""
        profile.updated_by = admin_user
        profile.save()
        from apps.notifications.services import notify_user

        notify_user(
            profile.user,
            title=f"{wanted.capitalize()} service {'approved' if approve else 'not approved'}",
            body=(
                f"You will now get {wanted} requests."
                if approve
                else f"The admin did not approve {wanted} service. Your present work continues."
            ),
            data={"event": "vehicle_decided"},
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
        is_car = vertical == "car"
        radius_km = radius_km or (
            settings.CAR_SEARCH_RADIUS_KM if is_car else settings.DEFAULT_SEARCH_RADIUS_KM
        )
        qs = MechanicProfile.active.filter(
            is_online=True,
            last_seen_at__gte=MechanicProfile.presence_cutoff(),
            approval_status=MechanicProfile.ApprovalStatus.APPROVED,
        ).exclude(
            # Colleagues only do runs for their workshop; customers book the workshop.
            user__in=MechanicWorkshopMember.active.filter(is_active=True).values("member_user")
        ).select_related("user")
        if is_car:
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
            # Garages are few, so a garage's own (bike) radius does not hide it from car customers.
            if dist <= (radius_km if is_car else min(radius_km, m.service_radius_km)):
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
