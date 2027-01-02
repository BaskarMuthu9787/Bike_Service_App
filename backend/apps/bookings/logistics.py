"""Doorstep pickup / return pricing — only when service_mode is pickup."""

from __future__ import annotations

import logging
from decimal import Decimal

from django.conf import settings

from apps.core.routing import RoutingServiceError, driving_route
from apps.mechanics.models import MechanicProfile
from apps.mechanics.services import haversine_km

from .models import Booking

logger = logging.getLogger(__name__)


def rate_per_km(vertical: str = Booking.Vertical.BIKE) -> Decimal:
    if vertical == Booking.Vertical.CAR:
        return Decimal(str(settings.CAR_LOGISTICS_RATE_PER_KM))
    return Decimal(str(getattr(settings, "LOGISTICS_RATE_PER_KM", 4)))


def min_trip_fee() -> Decimal:
    return Decimal(str(settings.LOGISTICS_MIN_TRIP_FEE))


def fee_from_km(distance_km: float, vertical: str = Booking.Vertical.BIKE) -> Decimal:
    """Price of one doorstep trip. Call it only when somebody really makes the trip."""
    km = max(float(distance_km), 0)
    return max(Decimal(str(km)) * rate_per_km(vertical), min_trip_fee()).quantize(Decimal("0.01"))


def mechanic_workshop_coords(mechanic: MechanicProfile) -> tuple[float, float] | None:
    if mechanic.base_latitude is not None and mechanic.base_longitude is not None:
        return float(mechanic.base_latitude), float(mechanic.base_longitude)
    if mechanic.current_latitude is not None and mechanic.current_longitude is not None:
        return float(mechanic.current_latitude), float(mechanic.current_longitude)
    return None


def _use_road_routing() -> bool:
    return getattr(settings, "LOGISTICS_USE_ROAD_DISTANCE", True)


def road_distance_km(
    from_lat: float,
    from_lng: float,
    to_lat: float,
    to_lng: float,
    *,
    context: str = "leg",
) -> tuple[float, str]:
    """
    Driving distance (OSRM) when enabled; straight-line haversine fallback if routing fails.
    Returns (km, source) where source is 'road' or 'straight'.
    """
    if not _use_road_routing():
        km = haversine_km(from_lat, from_lng, to_lat, to_lng)
        return km, "straight"

    try:
        result = driving_route(from_lat, from_lng, to_lat, to_lng)
    except (RoutingServiceError, ValueError) as exc:
        logger.warning("Road routing failed for %s: %s — using straight-line", context, exc)
        km = haversine_km(from_lat, from_lng, to_lat, to_lng)
        return km, "straight"

    if result.get("found") and result.get("distance_km") is not None:
        return float(result["distance_km"]), "road"

    logger.info("No OSRM route for %s — using straight-line distance", context)
    km = haversine_km(from_lat, from_lng, to_lat, to_lng)
    return km, "straight"


def pickup_distance_with_source(
    mechanic: MechanicProfile,
    latitude: float,
    longitude: float,
    *,
    context: str = "pickup",
) -> tuple[float, str]:
    origin = mechanic_workshop_coords(mechanic)
    if not origin:
        return 0.0, "straight"
    return road_distance_km(
        origin[0],
        origin[1],
        float(latitude),
        float(longitude),
        context=context,
    )


def pickup_distance_km(booking: Booking, mechanic: MechanicProfile) -> float:
    km, _source = pickup_distance_with_source(
        mechanic,
        float(booking.latitude),
        float(booking.longitude),
        context=f"booking-{booking.pk or 'new'}-pickup",
    )
    return km


def preview_booking_price(
    *,
    mechanic: MechanicProfile,
    latitude,
    longitude,
    service_mode: str,
    vertical: str = Booking.Vertical.BIKE,
) -> dict:
    """Estimate pickup fee and advance using the same rules as create + advance pay."""
    from apps.payments.services import PaymentService

    from .services import cancellation_fee_amount

    pickup_km = Decimal("0.00")
    pickup_fee = Decimal("0.00")
    source = "none"
    estimated = False
    if service_mode == Booking.ServiceMode.PICKUP:
        km, source = pickup_distance_with_source(
            mechanic,
            float(latitude),
            float(longitude),
            context="price-preview",
        )
        pickup_km = Decimal(str(round(km, 2)))
        pickup_fee = fee_from_km(float(pickup_km), vertical)
        estimated = source != "road"

    gst = (pickup_fee * Decimal(str(settings.GST_PERCENT)) / Decimal("100")).quantize(Decimal("0.01"))
    platform = (
        pickup_fee * Decimal(str(settings.PLATFORM_FEE_PERCENT)) / Decimal("100")
    ).quantize(Decimal("0.01"))
    total = pickup_fee + gst + platform

    advance = PaymentService.compute_amount(
        type("PreviewBooking", (), {"total_amount": total, "amount_due": total, "vertical": vertical})(),
        "advance",
    )
    return {
        "service_mode": service_mode,
        "rate_per_km": str(rate_per_km(vertical)),
        "min_trip_fee": str(min_trip_fee()),
        "pickup_distance_km": str(pickup_km),
        "pickup_fee": str(pickup_fee),
        "distance_source": source,
        "fee_estimated": estimated,
        "gst_amount": str(gst),
        "platform_fee": str(platform),
        "estimated_total": str(total),
        "advance_amount": str(advance),
        "cancellation_fee": str(cancellation_fee_amount(vertical)),
        "gst_percent": str(settings.GST_PERCENT),
        "platform_fee_percent": str(settings.PLATFORM_FEE_PERCENT),
    }


def drop_distance_km(
    booking: Booking,
    mechanic: MechanicProfile,
    *,
    drop_lat: float | None = None,
    drop_lng: float | None = None,
) -> float:
    origin = mechanic_workshop_coords(mechanic)
    if not origin:
        return 0.0
    if booking.drop_mode == Booking.DropMode.WORKSHOP_PICKUP:
        return 0.0
    if booking.drop_mode == Booking.DropMode.RETURN_TO_PICKUP:
        end = (float(booking.latitude), float(booking.longitude))
    elif booking.drop_mode == Booking.DropMode.RETURN_TO_CUSTOM:
        if drop_lat is None or drop_lng is None:
            if booking.drop_latitude is None or booking.drop_longitude is None:
                return 0.0
            end = (float(booking.drop_latitude), float(booking.drop_longitude))
        else:
            end = (drop_lat, drop_lng)
    else:
        return 0.0
    km, _source = road_distance_km(
        origin[0],
        origin[1],
        end[0],
        end[1],
        context=f"booking-{booking.pk or 'new'}-drop",
    )
    return km