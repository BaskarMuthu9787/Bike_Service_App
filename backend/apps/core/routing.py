"""Driving route helpers (OSRM public API, proxied via Django)."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any

from django.conf import settings


class RoutingServiceError(Exception):
    """OSRM unreachable or invalid response."""


def _osrm_base_url() -> str:
    return getattr(settings, "OSRM_ROUTING_URL", "https://router.project-osrm.org").rstrip("/")


def driving_route(from_lat: float, from_lng: float, to_lat: float, to_lng: float) -> dict[str, Any]:
    """
    Fetch a driving route between two WGS84 points.
    Returns Leaflet-friendly positions [[lat, lng], ...] plus distance/duration summaries.
    """
    for name, val in (
        ("from_lat", from_lat),
        ("from_lng", from_lng),
        ("to_lat", to_lat),
        ("to_lng", to_lng),
    ):
        if not (-90 <= val <= 90 if "lat" in name else -180 <= val <= 180):
            raise ValueError(f"Invalid {name}")

    # OSRM expects coordinates as lng,lat
    path = f"{from_lng},{from_lat};{to_lng},{to_lat}"
    url = (
        f"{_osrm_base_url()}/route/v1/driving/{path}"
        "?overview=full&geometries=geojson&steps=false"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "ChennaiBikeCare/1.0"})
    timeout = int(getattr(settings, "OSRM_REQUEST_TIMEOUT_SECONDS", 10))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise RoutingServiceError(str(exc)) from exc

    if payload.get("code") != "Ok" or not payload.get("routes"):
        return {
            "found": False,
            "distance_km": None,
            "duration_min": None,
            "positions": [],
        }

    route = payload["routes"][0]
    geometry = route.get("geometry") or {}
    coords = geometry.get("coordinates") or []
    positions: list[list[float]] = []
    for pair in coords:
        if isinstance(pair, (list, tuple)) and len(pair) >= 2:
            lng, lat = float(pair[0]), float(pair[1])
            positions.append([lat, lng])

    distance_m = float(route.get("distance") or 0)
    duration_s = float(route.get("duration") or 0)

    return {
        "found": len(positions) >= 2,
        "distance_km": round(distance_m / 1000, 2) if distance_m else None,
        "duration_min": round(duration_s / 60) if duration_s else None,
        "positions": positions,
    }
