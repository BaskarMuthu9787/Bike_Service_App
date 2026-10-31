from decimal import Decimal, InvalidOperation

from geopy.exc import GeocoderServiceError
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .geocoding import reverse_geocode
from .routing import RoutingServiceError, driving_route


class HealthView(APIView):
    """Lightweight ping for frontend connectivity checks (login page, dev tools)."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"status": "ok"})


class ReverseGeocodeView(APIView):
    """Resolve lat/lng to address fields for booking location (Nominatim)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        lat_raw = request.query_params.get("lat")
        lng_raw = request.query_params.get("lng")
        if lat_raw is None or lng_raw is None:
            return Response(
                {"detail": "lat and lng query parameters are required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            lat = float(Decimal(str(lat_raw)))
            lng = float(Decimal(str(lng_raw)))
        except (InvalidOperation, ValueError, TypeError):
            return Response({"detail": "Invalid lat or lng"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            data = reverse_geocode(lat, lng)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except GeocoderServiceError:
            return Response(
                {"detail": "Address lookup service unavailable. Try again or enter manually."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(data)


class RouteView(APIView):
    """Driving route between two points (OSRM, server-side proxy)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        params = {
            "from_lat": request.query_params.get("from_lat"),
            "from_lng": request.query_params.get("from_lng"),
            "to_lat": request.query_params.get("to_lat"),
            "to_lng": request.query_params.get("to_lng"),
        }
        if any(v is None or v == "" for v in params.values()):
            return Response(
                {"detail": "from_lat, from_lng, to_lat, and to_lng are required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            coords = {k: float(Decimal(str(v))) for k, v in params.items()}
        except (InvalidOperation, ValueError, TypeError):
            return Response({"detail": "Invalid coordinates"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            data = driving_route(
                coords["from_lat"],
                coords["from_lng"],
                coords["to_lat"],
                coords["to_lng"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except RoutingServiceError:
            return Response(
                {"detail": "Route service unavailable. Try again shortly."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(data)
