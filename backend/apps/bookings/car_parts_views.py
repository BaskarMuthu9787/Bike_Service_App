from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bikes.car_serializers import clean_vin
from apps.core.permissions import IsMechanic

from . import car_parts
from .access import can_view_booking, colleague_leg_assignment
from .car_showroom_portal import ask_showrooms
from .car_showrooms import find_showroom, showrooms_for
from .photos import clean_photo, photo_response
from .models import Booking, CarPart, CarPartQuote, CarShowroom


class QuoteSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=1)

    class Meta:
        model = CarPartQuote
        fields = ("id", "place", "showroom", "phone", "price", "kind", "kind_label", "ready_on", "note")


class PartSerializer(serializers.ModelSerializer):
    """For the garage only: every showroom's price."""

    quotes = serializers.SerializerMethodField()
    decision = serializers.CharField(source="repair_option.customer_decision", default=None, read_only=True)
    quantity = serializers.IntegerField(min_value=1, max_value=50, default=1)
    run_status = serializers.CharField(source="run.status", default=None, read_only=True)
    run_name = serializers.SerializerMethodField()
    ready = serializers.SerializerMethodField()
    has_photo = serializers.SerializerMethodField()
    has_bill_photo = serializers.SerializerMethodField()
    asks = serializers.SerializerMethodField()

    class Meta:
        model = CarPart
        fields = (
            "id", "name", "part_number", "quantity", "status", "chosen_quote", "listed_quote",
            "repair_option", "decision", "expected_on", "arrived_at", "bill_number", "quotes",
            "collect_by", "listed_collect_by", "collect_km", "collect_fee", "run_status", "run_name",
            "ready", "has_photo", "has_bill_photo", "asks",
        )
        read_only_fields = (
            "status", "chosen_quote", "listed_quote", "repair_option", "expected_on", "arrived_at", "bill_number",
            "collect_by", "listed_collect_by", "collect_km", "collect_fee",
        )

    def get_ready(self, obj):
        return obj.ready_at is not None

    def get_has_photo(self, obj):
        return bool(obj.photo)

    def get_has_bill_photo(self, obj):
        return bool(obj.bill_photo)

    def get_asks(self, obj):
        return [
            {"showroom": a.showroom_id, "name": a.showroom.name, "status": a.status, "status_label": a.get_status_display()}
            for a in obj.asks.all()
        ]

    def get_run_name(self, obj):
        return obj.run.assigned_user.full_name if obj.run else ""

    def get_quotes(self, obj):
        return QuoteSerializer([q for q in obj.quotes.all() if not q.is_deleted], many=True).data


class ActionSerializer(serializers.Serializer):
    quote = serializers.IntegerField(required=False)
    expected_on = serializers.DateField(required=False, allow_null=True)
    bill_number = serializers.CharField(required=False, allow_blank=True, max_length=60)
    collect_by = serializers.CharField(required=False)
    member = serializers.IntegerField(required=False)
    showrooms = serializers.ListField(child=serializers.IntegerField(), required=False)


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
        parts = CarPart.active.filter(booking=booking).select_related("repair_option", "run__assigned_user").prefetch_related("quotes", "asks__showroom")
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

        def work(booking):
            quote = dict(data.validated_data)
            if quote.get("place"):
                # Only a showroom this garage can see.
                quote["place"] = find_showroom(booking, quote["place"].pk)
            car_parts.add_quote(booking, request.user, part_id, **quote)

        return self.run(booking_id, work)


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
            elif action == "collect-by":
                car_parts.set_collect_by(booking, user, part_id, sent.get("collect_by", ""))
            elif action == "ask":
                ask_showrooms(booking, user, part_id, sent.get("showrooms") or [])
            elif action == "colleague":
                car_parts.send_colleague(booking, user, part_id, sent.get("member") or 0)
            elif action == "arrived":
                car_parts.part_arrived(booking, user, part_id, sent.get("bill_number", ""))
            else:
                raise ValueError("Unknown action")

        return self.run(booking_id, work)


def _visible_booking(user, booking_id):
    booking = Booking.active.select_related("mechanic__user", "car", "customer").filter(pk=booking_id).first()
    if booking and (can_view_booking(user, booking) or colleague_leg_assignment(user, booking)):
        return booking
    return None


class CarPartPhotoView(_GarageView):
    """The old part, or the showroom's bill. Added by the garage, seen by people on the booking."""

    FIELDS = {"photo": "photo", "bill-photo": "bill_photo"}

    def get_permissions(self):
        return [permissions.IsAuthenticated()] if self.request.method == "GET" else super().get_permissions()

    def get(self, request, booking_id, part_id, kind):
        booking = _visible_booking(request.user, booking_id)
        part = booking and CarPart.active.filter(pk=part_id, booking=booking).first()
        return photo_response(getattr(part, self.FIELDS[kind], None))

    def post(self, request, booking_id, part_id, kind):
        def save(booking):
            part = CarPart.active.filter(pk=part_id, booking=booking).first()
            if not part:
                raise ValueError("Part not found")
            setattr(part, self.FIELDS[kind], clean_photo(request.FILES.get("photo")))
            part.updated_by = request.user
            part.save()

        return self.run(booking_id, save)


class CarPartMoveView(APIView):
    """The person who fetches the part says where it is: garage, colleague or car owner."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, booking_id, part_id, step):
        booking = _visible_booking(request.user, booking_id)
        if not booking:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        move = car_parts.part_collected if step == "collected" else car_parts.part_arrived
        try:
            part = move(booking, request.user, part_id)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"id": part.id, "status": part.status})


class ShowroomSerializer(serializers.ModelSerializer):
    class Meta:
        model = CarShowroom
        fields = ("name", "phone", "address", "latitude", "longitude")


class ShowroomsView(APIView):
    """Showrooms of the car's brand near the garage."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, booking_id):
        booking = _visible_booking(request.user, booking_id)
        if not booking or booking.vertical != Booking.Vertical.CAR:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(showrooms_for(booking))

    def post(self, request, booking_id):
        booking = _visible_booking(request.user, booking_id)
        if not booking:
            return Response({"detail": "Booking not found"}, status=status.HTTP_404_NOT_FOUND)
        try:
            car_parts.check_garage(booking, request.user)
        except (PermissionError, ValueError) as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        data = ShowroomSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        CarShowroom.objects.create(
            brand=booking.car.brand, added_by=booking.mechanic, created_by=request.user, **data.validated_data
        )
        return Response(showrooms_for(booking), status=status.HTTP_201_CREATED)
