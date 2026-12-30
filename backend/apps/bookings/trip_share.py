"""Google Maps trip links for live pickup / return legs (pickup bookings only)."""

from __future__ import annotations

from urllib.parse import urlencode

from apps.mechanics.models import MechanicProfile

from .models import Booking


def google_maps_directions_url(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
) -> str:
    q = urlencode(
        {
            "api": "1",
            "origin": f"{from_lat},{from_lng}",
            "destination": f"{to_lat},{to_lng}",
            "travelmode": "driving",
        }
    )
    return f"https://www.google.com/maps/dir/?{q}"


def trip_destination(booking: Booking) -> tuple[float, float, str]:
    """Return (lat, lng, label) for the customer-facing end of the current leg."""
    if booking.status == Booking.Status.ON_THE_WAY:
        return (
            float(booking.latitude),
            float(booking.longitude),
            "your pickup location",
        )
    if booking.status == Booking.Status.RETURN_ON_THE_WAY:
        if booking.drop_mode == Booking.DropMode.RETURN_TO_CUSTOM:
            if booking.drop_latitude is None or booking.drop_longitude is None:
                raise ValueError("Drop location is not set.")
            return (
                float(booking.drop_latitude),
                float(booking.drop_longitude),
                "drop location",
            )
        return (
            float(booking.latitude),
            float(booking.longitude),
            "your pickup address",
        )
    raise ValueError("Trip sharing is only available while on the way for pickup or return.")


def mechanic_origin(
    mechanic: MechanicProfile,
    *,
    latitude: float | None = None,
    longitude: float | None = None,
) -> tuple[float, float]:
    if latitude is not None and longitude is not None:
        return float(latitude), float(longitude)
    if mechanic.current_latitude is not None and mechanic.current_longitude is not None:
        return float(mechanic.current_latitude), float(mechanic.current_longitude)
    if mechanic.base_latitude is not None and mechanic.base_longitude is not None:
        return float(mechanic.base_latitude), float(mechanic.base_longitude)
    raise ValueError("Update your location (GPS) before sharing the trip.")


def build_trip_share_url(
    booking: Booking,
    mechanic: MechanicProfile,
    *,
    latitude: float | None = None,
    longitude: float | None = None,
) -> str:
    dest_lat, dest_lng, _label = trip_destination(booking)
    orig_lat, orig_lng = mechanic_origin(mechanic, latitude=latitude, longitude=longitude)
    return google_maps_directions_url(orig_lat, orig_lng, dest_lat, dest_lng)