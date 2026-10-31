from django.contrib.auth import get_user_model
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.serializers import UserSerializer
from apps.bikes.models import Bike
from apps.bikes.serializers import BikeSerializer
from apps.bookings.models import Booking
from apps.bookings.serializers import BookingSerializer
from apps.core.permissions import IsAdminRole
from apps.payments.models import Payment
from apps.payments.serializers import PaymentSerializer
from apps.reviews.models import Review
from apps.reviews.views import ReviewSerializer

User = get_user_model()


class AdminOverviewView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        return Response(
            {
                "customers": UserSerializer(
                    User.objects.filter(role="customer", is_deleted=False)[:20], many=True
                ).data,
                "mechanics": UserSerializer(
                    User.objects.filter(role="mechanic", is_deleted=False)[:20], many=True
                ).data,
                "recent_bookings": BookingSerializer(
                    Booking.active.select_related("customer", "bike", "mechanic")[:20], many=True
                ).data,
                "recent_payments": PaymentSerializer(Payment.active.all()[:20], many=True).data,
                "recent_reviews": ReviewSerializer(Review.objects.all()[:20], many=True).data,
                "bikes": BikeSerializer(Bike.active.all()[:20], many=True).data,
            }
        )


class GSTConfigView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        from django.conf import settings

        return Response(
            {
                "gst_percent": settings.GST_PERCENT,
                "platform_fee_percent": settings.PLATFORM_FEE_PERCENT,
                "default_search_radius_km": settings.DEFAULT_SEARCH_RADIUS_KM,
            }
        )
