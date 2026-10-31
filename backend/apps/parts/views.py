from django.conf import settings
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.models import Booking
from apps.core.permissions import IsCustomer

from .models import PartCategory, PartShop, ShopStock
from .serializers import PartCategorySerializer, PartShopSerializer, ShopStockSerializer
from .discount_service import apply_mechanic_pricing
from .services import search_stock, suggestions_for_part_descriptions


class PartCategoryListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = PartCategory.active.all()
        return Response(PartCategorySerializer(qs, many=True).data)


class PartSearchView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            lat = float(request.query_params["lat"])
            lng = float(request.query_params["lng"])
        except (KeyError, ValueError, TypeError):
            return Response({"detail": "lat and lng required"}, status=status.HTTP_400_BAD_REQUEST)
        q = request.query_params.get("q", "")
        category = request.query_params.get("category") or None
        sort = request.query_params.get("sort", "price")
        if sort not in ("price", "distance"):
            sort = "price"
        try:
            radius = float(request.query_params.get("radius_km", settings.DEFAULT_SEARCH_RADIUS_KM))
        except (TypeError, ValueError):
            radius = settings.DEFAULT_SEARCH_RADIUS_KM
        data = search_stock(lat=lat, lng=lng, radius_km=radius, q=q, category_code=category, sort=sort)
        mechanic_id = None
        if request.user.role == "mechanic" and hasattr(request.user, "mechanic_profile"):
            mechanic_id = request.user.mechanic_profile.id
        data = apply_mechanic_pricing(data, mechanic_id)
        return Response(data)


class PartShopDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, shop_id):
        try:
            shop = PartShop.active.get(pk=shop_id, is_active=True)
        except PartShop.DoesNotExist:
            return Response({"detail": "Shop not found"}, status=status.HTTP_404_NOT_FOUND)
        stock = ShopStock.active.filter(shop=shop).select_related("product", "product__category")
        return Response(
            {
                "shop": PartShopSerializer(shop).data,
                "stock": ShopStockSerializer(stock, many=True).data,
            }
        )


class BookingPartSuggestionsView(APIView):
    permission_classes = [IsCustomer]

    def get(self, request, booking_id):
        try:
            booking = Booking.active.get(pk=booking_id, customer=request.user)
        except Booking.DoesNotExist:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)

        part_lines = booking.estimate_items.filter(item_type="part", is_deleted=False)
        descriptions = [
            (line.description, str(line.unit_price) if line.unit_price is not None else None)
            for line in part_lines
        ]
        if not descriptions:
            return Response({"booking_id": booking.id, "lines": []})

        try:
            radius = float(request.query_params.get("radius_km", settings.DEFAULT_SEARCH_RADIUS_KM))
        except (TypeError, ValueError):
            radius = settings.DEFAULT_SEARCH_RADIUS_KM

        lines = suggestions_for_part_descriptions(
            lat=float(booking.latitude),
            lng=float(booking.longitude),
            descriptions=descriptions,
            radius_km=radius,
        )
        return Response(
            {
                "booking_id": booking.id,
                "booking_number": booking.booking_number,
                "latitude": str(booking.latitude),
                "longitude": str(booking.longitude),
                "lines": lines,
            }
        )
