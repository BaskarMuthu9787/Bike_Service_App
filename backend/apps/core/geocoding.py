"""Reverse geocoding helpers (OpenStreetMap Nominatim via geopy)."""

from __future__ import annotations

from typing import Any

from geopy.exc import GeocoderServiceError, GeocoderTimedOut
from geopy.geocoders import Nominatim

NOMINATIM_USER_AGENT = "ChennaiBikeCare/1.0 (bike-service-app)"


def parse_nominatim_address(addr: dict[str, Any]) -> dict[str, str]:
    """Map Nominatim addressdetails to booking form fields."""
    line_parts: list[str] = []
    if addr.get("house_number"):
        line_parts.append(str(addr["house_number"]))
    for key in ("road", "pedestrian", "footway", "residential"):
        if addr.get(key):
            line_parts.append(str(addr[key]))
            break
    if not line_parts:
        for key in ("neighbourhood", "suburb", "quarter", "hamlet"):
            if addr.get(key):
                line_parts.append(str(addr[key]))
                break
    address_line = ", ".join(line_parts).strip()[:255]

    pincode = str(addr.get("postcode") or "").strip()[:10]

    city = (
        addr.get("city")
        or addr.get("town")
        or addr.get("village")
        or addr.get("municipality")
        or addr.get("county")
        or addr.get("state_district")
        or ""
    )
    city = str(city).strip()[:100]

    landmark_parts: list[str] = []
    for key in (
        "amenity",
        "shop",
        "building",
        "tourism",
        "railway",
        "public_building",
        "commercial",
    ):
        val = addr.get(key)
        if val:
            landmark_parts.append(str(val))
    suburb = addr.get("suburb") or addr.get("neighbourhood")
    if suburb and str(suburb) not in address_line:
        landmark_parts.append(f"Near {suburb}")
    landmark = landmark_parts[0][:255] if landmark_parts else ""

    return {
        "address_line": address_line,
        "city": city,
        "pincode": pincode,
        "landmark": landmark,
    }


def reverse_geocode(lat: float, lng: float) -> dict[str, str]:
    """
    Reverse-geocode coordinates. Returns form field values (may be partial).
    Raises ValueError if no result; GeocoderServiceError / GeocoderTimedOut on service failure.
    """
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise ValueError("Invalid coordinates")

    geolocator = Nominatim(user_agent=NOMINATIM_USER_AGENT, timeout=10)
    try:
        location = geolocator.reverse(
            (lat, lng),
            exactly_one=True,
            addressdetails=True,
            language="en",
        )
    except (GeocoderServiceError, GeocoderTimedOut) as exc:
        raise GeocoderServiceError(str(exc)) from exc

    if not location:
        return {
            "address_line": "",
            "city": "",
            "pincode": "",
            "landmark": "",
            "display_name": "",
            "found": False,
        }

    raw = location.raw if isinstance(location.raw, dict) else {}
    addr = raw.get("address") or {}
    if not isinstance(addr, dict):
        addr = {}

    parsed = parse_nominatim_address(addr)
    if not parsed["address_line"] and location.address:
        parsed["address_line"] = str(location.address)[:255]
    if not parsed["city"] and "Chennai" in (location.address or ""):
        parsed["city"] = "Chennai"

    parsed["display_name"] = str(location.address or raw.get("display_name") or "")[:500]
    parsed["found"] = bool(parsed["address_line"] or parsed["city"] or parsed["pincode"])
    return parsed
