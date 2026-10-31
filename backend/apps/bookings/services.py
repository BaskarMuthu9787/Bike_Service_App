from decimal import Decimal

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.mechanics.services import MechanicService, haversine_km

from .models import Booking, BookingStatusHistory, EstimateLineItem

ALLOWED_TRANSITIONS = {
    Booking.Status.REQUESTED: {
        Booking.Status.ACCEPTED,
        Booking.Status.REJECTED,
        Booking.Status.CANCELLED,
    },
    Booking.Status.ACCEPTED: {
        Booking.Status.ON_THE_WAY,
        Booking.Status.CANCELLED,
    },
    Booking.Status.ON_THE_WAY: {
        Booking.Status.VEHICLE_PICKED_UP,
        Booking.Status.IN_SERVICE,
        Booking.Status.CANCELLED,
    },
    Booking.Status.VEHICLE_PICKED_UP: {
        Booking.Status.IN_SERVICE,
        Booking.Status.CANCELLED,
    },
    Booking.Status.IN_SERVICE: {
        Booking.Status.WAITING_APPROVAL,
        Booking.Status.COMPLETED,
    },
    Booking.Status.WAITING_APPROVAL: {
        Booking.Status.IN_SERVICE,
        Booking.Status.COMPLETED,
        Booking.Status.CANCELLED,
    },
    Booking.Status.COMPLETED: {
        Booking.Status.PAYMENT_PENDING,
        Booking.Status.PAID,
    },
    Booking.Status.PAYMENT_PENDING: {
        Booking.Status.PAID,
    },
    Booking.Status.PAID: {
        Booking.Status.CLOSED,
    },
}


def generate_booking_number() -> str:
    now = timezone.now()
    return f"BS{now.strftime('%Y%m%d%H%M%S')}{now.microsecond // 1000:03d}"


class BookingService:
    @staticmethod
    def recalculate_totals(booking: Booking) -> Booking:
        labour = sum(
            (i.total_price for i in booking.estimate_items.filter(item_type="labour", is_deleted=False)),
            Decimal("0"),
        )
        parts = sum(
            (i.total_price for i in booking.estimate_items.filter(item_type="part", is_deleted=False)),
            Decimal("0"),
        )
        other = sum(
            (i.total_price for i in booking.estimate_items.filter(item_type="other", is_deleted=False)),
            Decimal("0"),
        )
        subtotal = labour + parts + other
        gst = (subtotal * Decimal(str(settings.GST_PERCENT)) / Decimal("100")).quantize(Decimal("0.01"))
        fee = (subtotal * Decimal(str(settings.PLATFORM_FEE_PERCENT)) / Decimal("100")).quantize(Decimal("0.01"))
        total = subtotal + gst + fee - booking.discount_amount
        booking.labour_amount = labour
        booking.parts_amount = parts
        booking.gst_amount = gst
        booking.platform_fee = fee
        booking.total_amount = max(total, Decimal("0"))
        booking.save(
            update_fields=[
                "labour_amount",
                "parts_amount",
                "gst_amount",
                "platform_fee",
                "total_amount",
                "updated_at",
            ]
        )
        return booking

    @staticmethod
    def broadcast_status(booking: Booking):
        channel_layer = get_channel_layer()
        if not channel_layer:
            return
        payload = {
            "type": "booking.status",
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "status": booking.status,
            "total_amount": str(booking.total_amount),
        }
        async_to_sync(channel_layer.group_send)(
            f"booking_{booking.id}",
            {"type": "booking_update", "data": payload},
        )

    @staticmethod
    @transaction.atomic
    def create_booking(*, customer, bike, data, media_files=None, preferred_mechanic=None) -> Booking:
        note = "Booking created"
        if preferred_mechanic is not None:
            data = {**data, "mechanic": preferred_mechanic}
            mech_user = preferred_mechanic.user
            note = f"Booking created · preferred mechanic {mech_user.full_name or mech_user.email}"
        booking = Booking.objects.create(
            booking_number=generate_booking_number(),
            customer=customer,
            bike=bike,
            created_by=customer,
            **data,
        )
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status="",
            to_status=Booking.Status.REQUESTED,
            changed_by=customer,
            note=note,
        )
        if preferred_mechanic is not None:
            from apps.notifications.services import notify_user

            notify_user(
                preferred_mechanic.user,
                title="New service request for you",
                body=f"{customer.full_name or customer.email} requested {booking.service_type.replace('_', ' ')} near you.",
                data={"booking_id": booking.id, "booking_number": booking.booking_number},
            )
        return booking

    @staticmethod
    @transaction.atomic
    def transition(booking: Booking, new_status: str, user, note: str = "") -> Booking:
        allowed = ALLOWED_TRANSITIONS.get(booking.status, set())
        if new_status not in allowed:
            raise ValueError(f"Cannot transition from {booking.status} to {new_status}")
        old = booking.status
        booking.status = new_status
        now = timezone.now()
        if new_status == Booking.Status.ACCEPTED:
            booking.accepted_at = now
        if new_status == Booking.Status.COMPLETED:
            booking.completed_at = now
            booking.status = Booking.Status.PAYMENT_PENDING
            new_status = Booking.Status.PAYMENT_PENDING
        if new_status == Booking.Status.PAID:
            booking.paid_at = now
        booking.updated_by = user
        booking.save()
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status=old,
            to_status=booking.status,
            changed_by=user,
            note=note,
        )
        BookingService.broadcast_status(booking)
        return booking

    @staticmethod
    @transaction.atomic
    def accept_booking(booking: Booking, mechanic_profile, user) -> Booking:
        if booking.status != Booking.Status.REQUESTED:
            raise ValueError("Booking is not available to accept")
        if not mechanic_profile.is_available:
            raise ValueError("Mechanic is not available")
        if booking.mechanic_id and booking.mechanic_id != mechanic_profile.id:
            raise ValueError("This request is for another mechanic")
        booking.mechanic = mechanic_profile
        booking.save(update_fields=["mechanic", "updated_at"])
        return BookingService.transition(booking, Booking.Status.ACCEPTED, user, "Accepted by mechanic")

    @staticmethod
    def nearby_open_requests(mechanic_profile, radius_km=None):
        from django.db.models import Q

        radius_km = radius_km or mechanic_profile.service_radius_km
        has_live = mechanic_profile.current_latitude and mechanic_profile.current_longitude
        has_base = mechanic_profile.base_latitude and mechanic_profile.base_longitude
        if not has_live and not has_base:
            return []
        # Open pool jobs, plus requests preferred for this mechanic
        qs = Booking.active.filter(status=Booking.Status.REQUESTED).filter(
            Q(mechanic__isnull=True) | Q(mechanic=mechanic_profile)
        )
        results = []
        for b in qs.select_related("customer", "bike", "mechanic"):
            preferred = b.mechanic_id == mechanic_profile.id
            if b.service_mode == Booking.ServiceMode.WORKSHOP_VISIT:
                if not has_base:
                    if preferred:
                        results.append((b, 0.0))
                    continue
                dist = haversine_km(
                    mechanic_profile.base_latitude,
                    mechanic_profile.base_longitude,
                    b.latitude,
                    b.longitude,
                )
            else:
                if not has_live:
                    if preferred:
                        results.append((b, 0.0))
                    continue
                dist = haversine_km(
                    mechanic_profile.current_latitude,
                    mechanic_profile.current_longitude,
                    b.latitude,
                    b.longitude,
                )
            if dist <= radius_km or preferred:
                results.append((b, dist))
        results.sort(key=lambda x: (0 if x[0].mechanic_id == mechanic_profile.id else 1, x[1]))
        return results

    @staticmethod
    @transaction.atomic
    def set_estimate(booking: Booking, items: list[dict], user) -> Booking:
        booking.estimate_items.filter(is_deleted=False).update(is_deleted=True)
        for item in items:
            qty = item.get("quantity", 1)
            unit = Decimal(str(item["unit_price"]))
            EstimateLineItem.objects.create(
                booking=booking,
                item_type=item["item_type"],
                description=item["description"],
                quantity=qty,
                unit_price=unit,
                total_price=unit * qty,
                created_by=user,
            )
        BookingService.recalculate_totals(booking)
        if booking.status == Booking.Status.IN_SERVICE:
            BookingService.transition(
                booking,
                Booking.Status.WAITING_APPROVAL,
                user,
                "Estimate submitted",
            )
        return booking
