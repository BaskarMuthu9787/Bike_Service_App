from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.models import Booking
from apps.core.permissions import IsCustomer

from .models import Review


class ReviewSerializer(serializers.ModelSerializer):
    customer_name = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = (
            "id",
            "booking",
            "customer",
            "customer_name",
            "mechanic",
            "rating",
            "comment",
            "created_at",
        )
        read_only_fields = ("id", "customer", "mechanic", "created_at", "customer_name")

    def get_customer_name(self, obj):
        user = obj.customer
        name = f"{user.first_name} {user.last_name}".strip()
        return name or user.email.split("@")[0]


class CreateReviewView(APIView):
    permission_classes = [IsCustomer]

    def post(self, request):
        booking_id = request.data.get("booking")
        rating = int(request.data.get("rating", 0))
        comment = request.data.get("comment", "")
        if rating < 1 or rating > 5:
            return Response({"detail": "Rating must be 1-5"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            booking = Booking.active.get(pk=booking_id, customer=request.user)
        except Booking.DoesNotExist:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        if booking.status not in (Booking.Status.RETURN_DELIVERED, Booking.Status.CLOSED):
            return Response(
                {"detail": "You can review after you get your vehicle back"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not booking.mechanic:
            return Response({"detail": "No mechanic assigned"}, status=status.HTTP_400_BAD_REQUEST)
        review, created = Review.objects.update_or_create(
            booking=booking,
            defaults={
                "customer": request.user,
                "mechanic": booking.mechanic,
                "rating": rating,
                "comment": comment,
            },
        )
        return Response(
            ReviewSerializer(review).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class MechanicReviewsView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, mechanic_id):
        qs = Review.objects.filter(mechanic_id=mechanic_id).select_related("customer")[:50]
        return Response(ReviewSerializer(qs, many=True).data)
