from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bikes.car_serializers import clean_vin
from apps.core.permissions import IsMechanic

from . import car_parts
from .models import Booking, CarPart, CarPartQuote


class QuoteSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=1)

    class Meta:
        model = CarPartQuote
        fields = ("id", "showroom", "phone", "price", "kind", "kind_label", "ready_on", "note")


class PartSerializer(serializers.ModelSerializer):
    """For the garage only: every showroom's price."""

    quotes = serializers.SerializerMethodField()
    decision = serializers.CharField(source="repair_option.customer_decision", default=None, read_only=True)
    quantity = serializers.IntegerField(min_value=1, max_value=50, default=1)

    class Meta:
        model = CarPart
        fields = (
            "id", "name", "part_number", "quantity", "status", "chosen_quote", "listed_quote",
            "repair_option", "decision", "expected_on", "arrived_at", "bill_number", "quotes",
        )
        read_only_fields = (
            "status", "chosen_quote", "listed_quote", "repair_option", "expected_on", "arrived_at", "bill_number",
        )

    def get_quotes(self, obj):
        return QuoteSerializer([q for q in obj.quotes.all() if not q.is_deleted], many=True).data


class ActionSerializer(serializers.Serializer):
    quote = serializers.IntegerField(required=False)
    expected_on = serializers.DateField(required=False, allow_null=True)
    bill_number = serializers.CharField(required=False, allow_blank=True, max_length=60)


class _GarageView(APIView):
    permission_classes = [IsMechanic]

    def run(self, booking_id, work):
        """Check who is asking, do the work, then send the garage's current list back."""
        booking = Booking.active.select_related("mechanic", "car", "customer").filter(pk=booking_id).first()
        try:
            if not booking:
                raise PermissionError("Booking not found")
            car_parts.check_garage(booking, self.request.user)
            work(booking)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        parts = CarPart.active.filter(booking=booking).select_related("repair_option").prefetch_related("quotes")
        return Response({"vin": booking.car.vin if booking.car else "", "parts": PartSerializer(parts, many=True).data})


class CarPartsView(_GarageView):
    def get(self, request, booking_id):
        return self.run(booking_id, lambda booking: None)

    def post(self, request, booking_id):
        data = PartSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self.run(booking_id, lambda b: car_parts.add_part(b, request.user, **data.validated_data))


class CarVinView(_GarageView):
    """The garage reads the chassis number off the car. It never replaces one that is saved."""

    def post(self, request, booking_id):
        vin = clean_vin(str(request.data.get("vin") or ""))

        def save(booking):
            if not vin:
                raise ValueError("Enter the chassis number")
            if booking.car.vin:
                raise ValueError("This car already has a chassis number")
            booking.car.vin = vin
            booking.car.save(update_fields=["vin", "updated_at"])

        return self.run(booking_id, save)


class CarPartView(_GarageView):
    def delete(self, request, booking_id, part_id):
        return self.run(booking_id, lambda b: car_parts.remove_part(b, request.user, part_id))


class CarPartQuotesView(_GarageView):
    def post(self, request, booking_id, part_id):
        data = QuoteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return self.run(
            booking_id, lambda b: car_parts.add_quote(b, request.user, part_id, **data.validated_data)
        )


class CarPartActionView(_GarageView):
    def post(self, request, booking_id, part_id, action):
        data = ActionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        sent = data.validated_data
        user = request.user

        def work(booking):
            if action == "choose":
                car_parts.choose_quote(booking, user, part_id, sent.get("quote") or 0)
            elif action == "order":
                car_parts.order_part(booking, user, part_id, sent.get("expected_on"))
            elif action == "date":
                if not sent.get("expected_on"):
                    raise ValueError("Choose the new date")
                car_parts.change_date(booking, user, part_id, sent["expected_on"])
            elif action == "arrived":
                car_parts.part_arrived(booking, user, part_id, sent.get("bill_number", ""))
            else:
                raise ValueError("Unknown action")

        return self.run(booking_id, work)
