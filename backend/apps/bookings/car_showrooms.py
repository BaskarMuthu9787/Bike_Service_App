"""Showrooms near the garage that sell parts for the car's brand, for the map."""

import re
import unicodedata

from django.db.models import Exists, OuterRef, Q

from apps.core.geo import haversine_km

from .logistics import fee_from_km, mechanic_workshop_coords
from .models import Booking, CarShowroom, CarShowroomStaff

MAX_KM = 50
SAME_BRAND = {
    "maruti": "marutisuzuki",
    "suzuki": "marutisuzuki",
    "vw": "volkswagen",
    "mercedes": "mercedesbenz",
    "benz": "mercedesbenz",
    "tatamotors": "tata",
    "mahindramahindra": "mahindra",
    "morrisgarages": "mg",
    "hyundaimotor": "hyundai",
}


def brand_key(brand: str) -> str:
    """"Škoda ", "SKODA" and "skoda" are one brand."""
    plain = unicodedata.normalize("NFKD", brand or "").encode("ascii", "ignore").decode().lower()
    key = re.sub(r"[^a-z0-9]", "", plain)
    return SAME_BRAND.get(key, key)


def visible_showrooms(booking: Booking):
    return CarShowroom.active.filter(published=True).filter(
        Q(added_by=None) | Q(added_by=booking.mechanic)
    )


def showrooms_for(booking: Booking) -> dict:
    """Nearest first. A garage's own additions are shown only on that garage's jobs."""
    start = mechanic_workshop_coords(booking.mechanic) if booking.mechanic_id else None
    brand = booking.car.brand if booking.car_id else ""
    places = []
    if start:
        rows = visible_showrooms(booking).filter(brand_key=brand_key(brand)).annotate(
            has_login=Exists(
                CarShowroomStaff.active.filter(showroom=OuterRef("pk"), approval_status="approved")
            )
        )
        for row in rows:
            km = haversine_km(*start, row.latitude, row.longitude)
            if km <= MAX_KM:
                places.append(
                    {
                        "id": row.id,
                        "name": row.name,
                        "phone": row.phone,
                        "address": row.address,
                        "lat": float(row.latitude),
                        "lng": float(row.longitude),
                        "approximate": row.approximate,
                        "hours": row.hours,
                        "photo": row.photo.url if row.photo else None,
                        "has_login": row.has_login,
                        "km": round(km, 1),
                        # By straight line. The repair list uses the road.
                        "collect_fee": str(fee_from_km(km, Booking.Vertical.CAR)),
                    }
                )
    places.sort(key=lambda p: p["km"])
    return {
        "brand": brand,
        "garage": {"lat": start[0], "lng": start[1]} if start else None,
        "showrooms": places,
    }


def find_showroom(booking: Booking, showroom_id: int) -> CarShowroom:
    place = visible_showrooms(booking).filter(pk=showroom_id).first()
    if not place:
        raise ValueError("Showroom not found")
    return place
