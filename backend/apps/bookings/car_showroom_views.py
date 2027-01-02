from django.db import transaction
from django.http import Http404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsAdminRole, IsCarShowroom
from apps.notifications.services import notify_admins, notify_user

from . import car_showroom_portal as portal
from .car_showrooms import brand_key
from .models import CarPart, CarPartAsk, CarPartQuote, CarShowroom, CarShowroomStaff
from .photos import clean_photo, photo_response


class DetailsSerializer(serializers.ModelSerializer):
    class Meta:
        model = CarShowroom
        fields = ("id", "name", "brand", "phone", "address", "hours", "latitude", "longitude", "photo", "approximate")
        read_only_fields = ("id", "photo", "approximate")


class AnswerSerializer(serializers.Serializer):
    no_stock = serializers.BooleanField(required=False, default=False)
    price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=1, required=False)
    kind = serializers.ChoiceField(choices=CarPartQuote.Kind.choices, default=CarPartQuote.Kind.GENUINE)
    ready_on = serializers.DateField(required=False, allow_null=True)
    note = serializers.CharField(required=False, allow_blank=True, max_length=200, default="")

    def validate(self, attrs):
        if not attrs["no_stock"] and "price" not in attrs:
            raise serializers.ValidationError({"price": "Enter the price"})
        return attrs


def _staff_data(staff, request) -> dict:
    return {
        "approval_status": staff.approval_status,
        "rejection_reason": staff.rejection_reason,
        "showroom": DetailsSerializer(staff.showroom, context={"request": request}).data,
    }


class _ShowroomView(APIView):
    permission_classes = [IsCarShowroom]

    def handle_exception(self, exc):
        if isinstance(exc, PermissionError):
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        if isinstance(exc, LookupError) and not isinstance(exc, (KeyError, IndexError)):
            return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
        if isinstance(exc, ValueError):
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return super().handle_exception(exc)


class MyShowroomView(_ShowroomView):
    """Join or add a showroom, then keep its details up to date."""

    def get(self, request):
        staff = portal.staff_of(request.user)
        return Response(_staff_data(staff, request) if staff else {"approval_status": None, "showroom": None})

    @transaction.atomic
    def post(self, request):
        staff = portal.staff_of(request.user)
        if staff and staff.approval_status != CarShowroomStaff.ApprovalStatus.REJECTED:
            raise ValueError("You already sent your showroom")
        if request.data.get("showroom"):
            place = CarShowroom.active.filter(
                pk=request.data["showroom"], published=True, added_by=None
            ).first()
            if not place:
                raise ValueError("Showroom not found")
        else:
            data = DetailsSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            place = CarShowroom.objects.create(published=False, created_by=request.user, **data.validated_data)
        staff, _new = CarShowroomStaff.objects.update_or_create(
            user=request.user,
            defaults={"showroom": place, "approval_status": "pending", "rejection_reason": "", "is_deleted": False},
        )
        notify_admins(
            title="Showroom waits for approval",
            body=f"{request.user.full_name} says they work at {place.name} ({place.brand}).",
            data={"event": "showroom_waiting", "screen": "showrooms"},
        )
        return Response(_staff_data(staff, request), status=status.HTTP_201_CREATED)

    def patch(self, request):
        place = portal.approved_showroom(request.user)
        data = DetailsSerializer(place, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        changed = dict(data.validated_data)
        changed.pop("brand", None)  # the brand decides which garages write to you, so an admin changes it
        if "latitude" in changed or "longitude" in changed:
            changed["approximate"] = False
        if request.FILES.get("photo"):
            changed["photo"] = clean_photo(request.FILES["photo"])
        for field, value in changed.items():
            setattr(place, field, value)
        place.updated_by = request.user
        place.save()
        return Response(_staff_data(portal.staff_of(request.user), request))


class ShowroomChoicesView(_ShowroomView):
    """Showrooms already on our map, to join instead of adding the same one twice."""

    def get(self, request):
        key = brand_key(request.query_params.get("brand", ""))
        rows = CarShowroom.active.filter(published=True, added_by=None, brand_key=key) if key else []
        return Response([{"id": r.id, "name": r.name, "address": r.address} for r in rows])


class RequestsView(_ShowroomView):
    def get(self, request):
        asks = (
            CarPartAsk.active.filter(showroom=portal.approved_showroom(request.user))
            .exclude(part__booking__is_deleted=True)
            .select_related("part__booking__car", "part__booking__mechanic__user", "quote")[:100]
        )
        return Response([portal.ask_for_showroom(a) for a in asks])


class AnswerView(_ShowroomView):
    def post(self, request, ask_id):
        data = AnswerSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        sent = data.validated_data
        if sent["no_stock"]:
            ask = portal.no_stock(request.user, ask_id)
        else:
            ask = portal.answer(
                request.user, ask_id, price=sent["price"], kind=sent["kind"],
                ready_on=sent.get("ready_on"), note=sent["note"],
            )
        return Response(portal.ask_for_showroom(ask))


class OrdersView(_ShowroomView):
    def get(self, request):
        orders = portal.orders_of(portal.approved_showroom(request.user)).order_by("-ordered_at")[:100]
        return Response([portal.order_for_showroom(p) for p in orders])


class OrderActionView(_ShowroomView):
    def post(self, request, part_id, action):
        if action == "ready":
            part = portal.mark_ready(request.user, part_id)
        elif action == "date":
            day = serializers.DateField().run_validation(request.data.get("expected_on"))
            part = portal.move_date(request.user, part_id, day)
        else:
            photo = request.FILES.get("photo")
            number = str(request.data.get("bill_number") or "").strip()[:60]
            if not photo and not number:
                raise ValueError("Add a photo or the number of the bill")
            part = portal.add_bill(request.user, part_id, clean_photo(photo) if photo else None, number)
        return Response(portal.order_for_showroom(part))


class ShowroomPhotoView(_ShowroomView):
    """A part's photo, only for a showroom that was asked for it or sells it."""

    def get(self, request, part_id, kind):
        showroom = portal.approved_showroom(request.user)
        part = CarPart.active.filter(pk=part_id).first()
        ordered = portal.orders_of(showroom).filter(pk=part_id).exists()
        asked = CarPartAsk.active.filter(part_id=part_id, showroom=showroom).exists()
        if not part or not (ordered or (asked and kind == "photo")):
            raise Http404
        return photo_response(part.photo if kind == "photo" else part.bill_photo)


class AdminShowroomsView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        rows = CarShowroomStaff.active.select_related("user", "showroom").order_by("-created_at")[:200]
        return Response(
            [
                {
                    "id": r.id,
                    "person": r.user.full_name,
                    "email": r.user.email,
                    "phone": r.user.phone,
                    "on_our_map": r.showroom.published,
                    **_staff_data(r, request),
                }
                for r in rows
            ]
        )


class AdminShowroomDecideView(APIView):
    permission_classes = [IsAdminRole]

    @transaction.atomic
    def post(self, request, staff_id):
        staff = CarShowroomStaff.active.select_related("user", "showroom").filter(pk=staff_id).first()
        if not staff:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        approve = request.data.get("approve") is True
        reason = str(request.data.get("reason") or "").strip()[:200]
        if not approve and not reason:
            return Response({"detail": "Write the reason"}, status=status.HTTP_400_BAD_REQUEST)
        staff.approval_status = "approved" if approve else "rejected"
        staff.rejection_reason = "" if approve else reason
        staff.updated_by = request.user
        staff.save()
        if approve and not staff.showroom.published:
            staff.showroom.published = True
            staff.showroom.save()
        notify_user(
            staff.user,
            title="Showroom approved" if approve else "Showroom not approved",
            body="Garages can now ask you for parts." if approve else reason,
            data={"event": "showroom_decided", "screen": "showroom"},
        )
        return Response(_staff_data(staff, request))
