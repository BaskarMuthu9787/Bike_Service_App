from copy import copy
from decimal import Decimal

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.mechanics.services import MechanicService, haversine_km

from .access import can_share_trip
from .logistics import drop_distance_km, fee_from_km, pickup_distance_km
from .models import Booking, BookingRepairOption, BookingStatusHistory, EstimateLineItem
from .trip_share import build_trip_share_url

TRAVEL_STATUSES = frozenset(
    {
        Booking.Status.ON_THE_WAY,
        Booking.Status.RETURN_ON_THE_WAY,
    }
)

ALLOWED_TRANSITIONS = {
    Booking.Status.REQUESTED: {
        Booking.Status.ACCEPTED,
        Booking.Status.REJECTED,
        Booking.Status.TIMED_OUT,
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
        Booking.Status.AWAITING_REPAIR_APPROVAL,
        Booking.Status.REPAIR_FINISHED,
    },
    Booking.Status.AWAITING_REPAIR_APPROVAL: {
        Booking.Status.IN_SERVICE,
        # Every repair deferred: straight to the inspection-fee bill.
        Booking.Status.WAITING_APPROVAL,
        Booking.Status.CANCELLED,
    },
    Booking.Status.REPAIR_FINISHED: {
        Booking.Status.WAITING_APPROVAL,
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
        # Owner raised the bill: customer has to accept it again.
        Booking.Status.WAITING_APPROVAL,
    },
    Booking.Status.PAID: {
        Booking.Status.CLOSED,
        Booking.Status.RETURN_ON_THE_WAY,
    },
    Booking.Status.RETURN_ON_THE_WAY: {
        Booking.Status.CLOSED,
    },
}

# Pickup from customer — vehicle must reach workshop before in_service.
PICKUP_ALLOWED_TRANSITIONS = {
    **ALLOWED_TRANSITIONS,
    Booking.Status.ON_THE_WAY: {
        Booking.Status.VEHICLE_PICKED_UP,
        Booking.Status.CANCELLED,
    },
    Booking.Status.VEHICLE_PICKED_UP: {
        Booking.Status.ON_THE_WAY_TO_WORKSHOP,
        Booking.Status.CANCELLED,
    },
    Booking.Status.ON_THE_WAY_TO_WORKSHOP: {
        Booking.Status.IN_SERVICE,
        Booking.Status.CANCELLED,
    },
}


def requires_doorstep_return(booking: Booking) -> bool:
    return booking.service_mode == Booking.ServiceMode.PICKUP and booking.drop_mode in (
        Booking.DropMode.RETURN_TO_PICKUP,
        Booking.DropMode.RETURN_TO_CUSTOM,
    )


BILL_EDIT_STATUSES = frozenset(
    {
        Booking.Status.IN_SERVICE,
        Booking.Status.REPAIR_FINISHED,
        Booking.Status.WAITING_APPROVAL,
        Booking.Status.PAYMENT_PENDING,
    }
)


def assert_final_payment_ready(booking: Booking) -> None:
    """Customer must accept the current bill and lock return type (pickup) before final UPI."""
    if booking.bill_change_pending:
        raise ValueError("The bill changed. Review and accept the new bill before paying.")
    if booking.service_mode == Booking.ServiceMode.PICKUP and not booking.drop_mode:
        raise ValueError(
            "Choose return delivery type (workshop pickup or doorstep drop) before paying the final bill."
        )


BILL_SENT_STATUSES = frozenset(
    {
        Booking.Status.WAITING_APPROVAL,
        Booking.Status.PAYMENT_PENDING,
    }
)


def bill_item_keys(booking: Booking) -> list[str]:
    return sorted(
        f"{item.item_type}:{item.description.strip().lower()}"
        for item in booking.estimate_items.filter(is_deleted=False)
    )


def bill_total(booking: Booking, work: Decimal) -> tuple[Decimal, Decimal, Decimal]:
    """(GST, platform fee, total) for this much work plus the booking's own trip fees."""
    subtotal = work
    if booking.service_mode == Booking.ServiceMode.PICKUP:
        subtotal += Decimal(booking.pickup_fee or 0) + Decimal(booking.drop_fee or 0)
    cent = Decimal("0.01")
    gst = (subtotal * Decimal(str(settings.GST_PERCENT)) / Decimal("100")).quantize(cent)
    fee = (subtotal * Decimal(str(settings.PLATFORM_FEE_PERCENT)) / Decimal("100")).quantize(cent)
    return gst, fee, max(subtotal + gst + fee - booking.discount_amount, Decimal("0"))


def remember_accepted_bill(booking: Booking) -> None:
    booking.accepted_bill = {
        "total": str(booking.total_amount),
        "items": bill_item_keys(booking),
    }
    booking.bill_change_pending = False
    booking.save(update_fields=["accepted_bill", "bill_change_pending", "updated_at"])


def assert_no_reported_payment(booking: Booking) -> None:
    """The amount must not move while the customer says they already paid it."""
    if booking.payments.filter(
        status="pending", customer_reported_at__isnull=False, is_deleted=False
    ).exclude(purpose="advance").exists():
        raise ValueError(
            "The customer has reported a payment. Confirm it before changing the bill."
        )


PRE_PICKUP_CANCEL_STATUSES = frozenset(
    {
        Booking.Status.REQUESTED,
        Booking.Status.ACCEPTED,
        Booking.Status.ON_THE_WAY,
    }
)

PICKUP_POSSESSION_STATUSES = frozenset(
    {
        Booking.Status.VEHICLE_PICKED_UP,
        Booking.Status.ON_THE_WAY_TO_WORKSHOP,
        Booking.Status.IN_SERVICE,
        Booking.Status.AWAITING_REPAIR_APPROVAL,
        Booking.Status.REPAIR_FINISHED,
        Booking.Status.WAITING_APPROVAL,
    }
)

WORKSHOP_POSSESSION_STATUSES = frozenset(
    {
        Booking.Status.IN_SERVICE,
        Booking.Status.AWAITING_REPAIR_APPROVAL,
        Booking.Status.REPAIR_FINISHED,
        Booking.Status.WAITING_APPROVAL,
    }
)

# The job is over without service; any advance has to go back to the customer.
DEAD_STATUSES = frozenset(
    {
        Booking.Status.REJECTED,
        Booking.Status.TIMED_OUT,
        Booking.Status.CANCELLED,
    }
)

AFTER_ACCEPT_CANCEL_STATUSES = frozenset(
    {
        Booking.Status.ACCEPTED,
        Booking.Status.ON_THE_WAY,
        *PICKUP_POSSESSION_STATUSES,
    }
)


def vehicle_in_workshop_possession(booking: Booking) -> bool:
    if booking.service_mode == Booking.ServiceMode.PICKUP:
        return booking.status in PICKUP_POSSESSION_STATUSES
    return booking.status in WORKSHOP_POSSESSION_STATUSES


CANCELLATION_FEE_LABEL = "Cancellation fee"

# After this the final bill takes over.
ADVANCE_STATUSES = frozenset(
    {
        Booking.Status.REQUESTED,
        Booking.Status.ACCEPTED,
        Booking.Status.ON_THE_WAY,
        Booking.Status.VEHICLE_PICKED_UP,
        Booking.Status.ON_THE_WAY_TO_WORKSHOP,
        Booking.Status.IN_SERVICE,
    }
)


def assert_advance_payable(booking: Booking) -> None:
    if booking.advance_paid > 0:
        raise ValueError("The advance is already paid")
    if booking.status not in ADVANCE_STATUSES:
        raise ValueError("The advance can no longer be paid. Pay the final bill instead.")


def owes_cancellation_charge(booking: Booking) -> bool:
    return (
        booking.status == Booking.Status.CANCELLED
        and booking.cancelled_by_id == booking.customer_id
        and ((booking.cancellation_fee or 0) > 0 or booking.vertical == Booking.Vertical.CAR)
        and booking.amount_due > 0
    )


def return_trip_charge(booking: Booking) -> tuple[Decimal, Decimal]:
    """(km, fee) to bring a vehicle back to its pickup address."""
    km = round(drop_distance_km(booking, booking.mechanic), 2)
    return Decimal(str(km)), fee_from_km(km, booking.vertical)


def cancellation_quote(booking: Booking, user) -> dict:
    """What cancelling right now would cost the customer. Mirrors cancel_booking."""
    from .car_cancel import cancel_lines, lines_total

    zero = Decimal("0.00")
    fee = total = trips = gst = zero
    lines: list[dict] = []
    if (
        user.id == booking.customer_id
        and booking.status != Booking.Status.REQUESTED
        and not cancelling_is_free(booking)
    ):
        fee = total = cancellation_fee_amount(booking.vertical)
        if vehicle_in_workshop_possession(booking):
            planned = copy(booking)
            if (
                booking.service_mode == Booking.ServiceMode.PICKUP
                and not booking.drop_mode
                and booking.mechanic_id
            ):
                planned.drop_mode = Booking.DropMode.RETURN_TO_PICKUP
                planned.drop_fee = return_trip_charge(planned)[1]
            if booking.vertical == Booking.Vertical.CAR:
                lines = cancel_lines(booking)
                work = lines_total(lines)
            else:
                work = sum(
                    (i.total_price for i in booking.estimate_items.filter(is_deleted=False)), zero
                )
            if booking.service_mode == Booking.ServiceMode.PICKUP:
                trips = Decimal(planned.pickup_fee or 0) + Decimal(planned.drop_fee or 0)
            gst, _platform_fee, charges = bill_total(planned, work)
            total += charges
    paid = booking.advance_paid
    return {
        "cancellation_fee": str(fee),
        "other_charges": str((total - fee).quantize(Decimal("0.01"))),
        "total": str(total.quantize(Decimal("0.01"))),
        # Cars only: what the customer pays for, one line each.
        "lines": [
            {"label": label, "amount": str(amount.quantize(Decimal("0.01")))}
            for label, amount in [
                *((line["description"], line["total_price"]) for line in lines),
                ("Pickup and return trips", trips),
                ("GST", gst),
            ]
            if amount > 0
        ]
        if booking.vertical == Booking.Vertical.CAR
        else [],
        "advance_paid": str(paid),
        "amount_due": str(max(total - paid, zero).quantize(Decimal("0.01"))),
        "refund": str(max(paid - total, zero).quantize(Decimal("0.01"))),
    }


def cancellation_fee_amount(vertical: str = Booking.Vertical.BIKE) -> Decimal:
    if vertical == Booking.Vertical.CAR:
        return Decimal(str(settings.CAR_CANCELLATION_FEE or 0)).quantize(Decimal("0.01"))
    return Decimal(str(getattr(settings, "BOOKING_CANCELLATION_FEE", 99) or 0)).quantize(
        Decimal("0.01")
    )


def cancelling_is_free(booking: Booking) -> bool:
    """While the car fee is 0, a customer pays nothing at all until they approve the repairs."""
    from .car_cancel import cancel_is_charged

    return (
        booking.vertical == Booking.Vertical.CAR
        and cancellation_fee_amount(booking.vertical) <= 0
        and not cancel_is_charged(booking)
    )


def approved_work_lines(option: BookingRepairOption) -> list[dict]:
    """The bill lines for one approved repair: labour, showroom parts, then the other parts."""
    from .car_parts import bill_lines

    def line(item_type: str, description: str, price: Decimal) -> dict:
        return {
            "item_type": item_type,
            "description": description,
            "quantity": 1,
            "unit_price": price,
            "total_price": price,
        }

    lines = [line("labour", option.display_label(), option.labour_amount)] if option.labour_amount > 0 else []
    showroom = bill_lines(option)
    rest = option.parts_amount - sum((part["total_price"] for part in showroom), Decimal("0"))
    lines += showroom
    if rest > 0:
        lines.append(line("part", f"Parts — {option.display_label()}", rest))
    return lines


def inspection_fee_amount() -> Decimal:
    return Decimal(str(getattr(settings, "BOOKING_INSPECTION_FEE", 99) or 0)).quantize(
        Decimal("0.01")
    )


INSPECTION_FEE_LABEL = "Inspection fee"


def allowed_status_transitions(booking: Booking, from_status: str) -> set[str]:
    if booking.service_mode == Booking.ServiceMode.PICKUP:
        graph = {status: set(targets) for status, targets in PICKUP_ALLOWED_TRANSITIONS.items()}
        if requires_doorstep_return(booking):
            graph[Booking.Status.PAID] = {Booking.Status.RETURN_FROM_WORKSHOP}
            graph[Booking.Status.RETURN_FROM_WORKSHOP] = {
                Booking.Status.RETURN_ON_THE_WAY,
                Booking.Status.CANCELLED,
            }
            graph[Booking.Status.RETURN_ON_THE_WAY] = {
                Booking.Status.RETURN_DELIVERED,
                Booking.Status.CANCELLED,
            }
            graph[Booking.Status.RETURN_DELIVERED] = {Booking.Status.CLOSED}
        elif booking.drop_mode == Booking.DropMode.WORKSHOP_PICKUP or not booking.drop_mode:
            graph[Booking.Status.PAID] = {Booking.Status.CLOSED}
        if booking.cancellation_return_pending:
            for status in PICKUP_POSSESSION_STATUSES:
                graph.setdefault(status, set()).add(Booking.Status.RETURN_FROM_WORKSHOP)
                graph.setdefault(status, set()).add(Booking.Status.CANCELLED)
            graph[Booking.Status.RETURN_DELIVERED] = {
                Booking.Status.CLOSED,
                Booking.Status.CANCELLED,
            }
            if booking.drop_mode == Booking.DropMode.WORKSHOP_PICKUP:
                for status in PICKUP_POSSESSION_STATUSES:
                    graph.setdefault(status, set()).add(Booking.Status.CANCELLED)
        return graph.get(from_status, set())
    allowed = set(ALLOWED_TRANSITIONS.get(from_status, set()))
    if booking.cancellation_return_pending and from_status in WORKSHOP_POSSESSION_STATUSES:
        allowed.add(Booking.Status.CANCELLED)
    return allowed


def request_timeout_delta():
    from datetime import timedelta

    minutes = int(getattr(settings, "BOOKING_REQUEST_TIMEOUT_MINUTES", 20) or 20)
    return timedelta(minutes=max(minutes, 1))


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
            (
                i.total_price
                for i in booking.estimate_items.filter(item_type="other", is_deleted=False).exclude(
                    description=CANCELLATION_FEE_LABEL
                )
            ),
            Decimal("0"),
        )
        if booking.cancelled_by_id and (
            booking.cancelled_by_id != booking.customer_id or cancelling_is_free(booking)
        ):
            # The workshop or an admin called it off, or cancelling is free: the customer owes nothing.
            gst = fee = total = Decimal("0")
        else:
            gst, fee, total = bill_total(booking, labour + parts + other)
            total += booking.cancellation_fee or Decimal("0")
        booking.labour_amount = labour
        booking.parts_amount = parts
        booking.gst_amount = gst
        booking.platform_fee = fee
        booking.total_amount = total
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
    def _send_live(booking_id: int, payload: dict) -> None:
        """Sent once the change is saved: a screen that reloads earlier would get the old data."""

        def send():
            channel_layer = get_channel_layer()
            if channel_layer:
                async_to_sync(channel_layer.group_send)(
                    f"booking_{booking_id}", {"type": "booking_update", "data": payload}
                )

        # A live-update failure must not turn a saved change into an error.
        transaction.on_commit(send, robust=True)

    @staticmethod
    def broadcast_status(booking: Booking):
        payload = {
            "type": "booking.status",
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "status": booking.status,
            "total_amount": str(booking.total_amount),
        }
        BookingService._send_live(booking.id, payload)

    @staticmethod
    def broadcast_trip_share(booking: Booking):
        if not booking.trip_share_url:
            return
        payload = {
            "type": "booking.trip_share",
            "booking_id": booking.id,
            "trip_share_url": booking.trip_share_url,
            "trip_share_leg": booking.trip_share_leg,
            "trip_share_updated_at": (
                booking.trip_share_updated_at.isoformat() if booking.trip_share_updated_at else None
            ),
        }
        BookingService._send_live(booking.id, payload)

    @staticmethod
    @transaction.atomic
    def share_trip(
        booking: Booking,
        mechanic_profile,
        user,
        *,
        latitude=None,
        longitude=None,
    ) -> Booking:
        if booking.service_mode != Booking.ServiceMode.PICKUP:
            raise ValueError("Trip sharing applies only to pickup bookings.")
        if not can_share_trip(user, booking):
            raise ValueError("Cannot share trip for this booking")
        if booking.status not in TRAVEL_STATUSES:
            raise ValueError("Share trip when status is On the way or Return delivery on the way.")
        url = build_trip_share_url(
            booking,
            mechanic_profile,
            latitude=latitude,
            longitude=longitude,
        )
        leg = (
            Booking.TripShareLeg.PICKUP
            if booking.status == Booking.Status.ON_THE_WAY
            else Booking.TripShareLeg.RETURN
        )
        booking.trip_share_url = url
        booking.trip_share_leg = leg
        booking.trip_share_updated_at = timezone.now()
        booking.updated_by = user
        booking.save(
            update_fields=[
                "trip_share_url",
                "trip_share_leg",
                "trip_share_updated_at",
                "updated_by",
                "updated_at",
            ]
        )
        if latitude is not None and longitude is not None:
            mechanic_profile.current_latitude = latitude
            mechanic_profile.current_longitude = longitude
            mechanic_profile.save(update_fields=["current_latitude", "current_longitude", "updated_at"])
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status=booking.status,
            to_status=booking.status,
            changed_by=user,
            note="Trip link shared with customer (Google Maps)",
        )
        BookingService.broadcast_trip_share(booking)
        from .field_runner import notify_customer_field_runner

        notify_customer_field_runner(booking, event="trip_share")
        return booking

    @staticmethod
    @transaction.atomic
    def create_booking(
        *,
        customer,
        vertical=Booking.Vertical.BIKE,
        bike=None,
        car=None,
        data,
        media_files=None,
        preferred_mechanic=None,
    ) -> Booking:
        note = "Booking created"
        if preferred_mechanic is not None:
            data = {**data, "mechanic": preferred_mechanic}
            mech_user = preferred_mechanic.user
            note = f"Booking created · preferred mechanic {mech_user.full_name or mech_user.email}"
        booking = Booking.objects.create(
            booking_number=generate_booking_number(),
            customer=customer,
            vertical=vertical,
            bike=bike,
            car=car,
            created_by=customer,
            request_expires_at=timezone.now() + request_timeout_delta(),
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
        if booking.service_mode == Booking.ServiceMode.PICKUP and booking.mechanic_id:
            BookingService.apply_pickup_logistics(booking)
        return booking

    @staticmethod
    def apply_pickup_logistics(booking: Booking) -> Booking:
        if booking.service_mode != Booking.ServiceMode.PICKUP or not booking.mechanic_id:
            return booking
        mechanic = booking.mechanic
        km = round(pickup_distance_km(booking, mechanic), 2)
        fee = fee_from_km(km, booking.vertical)
        booking.pickup_distance_km = Decimal(str(km))
        booking.pickup_fee = fee
        booking.save(update_fields=["pickup_distance_km", "pickup_fee", "updated_at"])
        return BookingService.recalculate_totals(booking)

    @staticmethod
    @transaction.atomic
    def set_return_preference(
        booking: Booking,
        *,
        drop_mode: str,
        user,
        drop_address_line: str = "",
        drop_landmark: str = "",
        drop_city: str = "",
        drop_pincode: str = "",
        drop_latitude=None,
        drop_longitude=None,
        drop_contact_name: str = "",
        drop_contact_phone: str = "",
    ) -> Booking:
        if booking.service_mode != Booking.ServiceMode.PICKUP:
            raise ValueError("Return options apply only to doorstep pickup bookings.")
        if booking.status not in (
            Booking.Status.WAITING_APPROVAL,
            Booking.Status.COMPLETED,
            Booking.Status.PAYMENT_PENDING,
        ):
            raise ValueError("Return option can be set after service estimate, before payment.")
        valid = {c[0] for c in Booking.DropMode.choices}
        if drop_mode not in valid:
            raise ValueError("Invalid return option.")
        if drop_mode == Booking.DropMode.RETURN_TO_CUSTOM:
            if not drop_address_line.strip():
                raise ValueError("Drop address is required.")
            if drop_latitude is None or drop_longitude is None:
                raise ValueError("Pin the drop location on the map.")
            if not drop_contact_phone.strip():
                raise ValueError("Contact phone is required for drop at another address.")
            if not drop_contact_name.strip():
                raise ValueError("Contact name is required for drop at another address.")
        booking.drop_mode = drop_mode
        booking.drop_address_line = drop_address_line.strip()
        booking.drop_landmark = drop_landmark.strip()
        booking.drop_city = drop_city.strip() or booking.city
        booking.drop_pincode = drop_pincode.strip()
        booking.drop_contact_name = drop_contact_name.strip()
        booking.drop_contact_phone = drop_contact_phone.strip()
        if drop_mode == Booking.DropMode.RETURN_TO_CUSTOM:
            booking.drop_latitude = drop_latitude
            booking.drop_longitude = drop_longitude
        else:
            booking.drop_latitude = None
            booking.drop_longitude = None
            booking.drop_address_line = ""
            booking.drop_landmark = ""
            booking.drop_pincode = ""
            booking.drop_contact_name = ""
            booking.drop_contact_phone = ""
        if not booking.mechanic_id:
            raise ValueError("Mechanic must be assigned before return pricing.")
        mechanic = booking.mechanic
        if drop_mode == Booking.DropMode.WORKSHOP_PICKUP:
            drop_km = 0.0
            drop_fee = Decimal("0")
        else:
            drop_km = round(
                drop_distance_km(
                    booking,
                    mechanic,
                    drop_lat=float(drop_latitude) if drop_latitude is not None else None,
                    drop_lng=float(drop_longitude) if drop_longitude is not None else None,
                ),
                2,
            )
            drop_fee = fee_from_km(drop_km, booking.vertical)
        previous_total = booking.total_amount
        booking.drop_distance_km = Decimal(str(drop_km))
        booking.drop_fee = drop_fee
        booking.updated_by = user
        booking.save(
            update_fields=[
                "drop_mode",
                "drop_address_line",
                "drop_landmark",
                "drop_city",
                "drop_pincode",
                "drop_latitude",
                "drop_longitude",
                "drop_contact_name",
                "drop_contact_phone",
                "drop_distance_km",
                "drop_fee",
                "updated_by",
                "updated_at",
            ]
        )
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status=booking.status,
            to_status=booking.status,
            changed_by=user,
            note=(
                f"Return option: {dict(Booking.DropMode.choices).get(drop_mode, drop_mode or '—')} "
                f"· drop {drop_km} km · ₹{drop_fee}"
            ),
        )
        BookingService.recalculate_totals(booking)
        if booking.accepted_bill:
            # The customer picked this delivery option, so its fee counts as accepted.
            accepted = Decimal(str(booking.accepted_bill["total"]))
            booking.accepted_bill = {
                **booking.accepted_bill,
                "total": str(accepted + booking.total_amount - previous_total),
            }
            booking.save(update_fields=["accepted_bill", "updated_at"])
        return booking

    @staticmethod
    @transaction.atomic
    def start_return_trip(booking: Booking, user) -> Booking:
        if booking.service_mode != Booking.ServiceMode.PICKUP:
            raise ValueError("Return trip applies only to pickup bookings.")
        if booking.drop_mode in ("", Booking.DropMode.WORKSHOP_PICKUP):
            raise ValueError("No doorstep return delivery for this booking.")
        if booking.cancellation_return_pending:
            if booking.status == Booking.Status.RETURN_FROM_WORKSHOP:
                return booking
            if booking.status not in PICKUP_POSSESSION_STATUSES:
                raise ValueError("Return after cancellation is not available for this status.")
        elif booking.status != Booking.Status.PAID:
            raise ValueError("Payment must be completed before return delivery.")
        booking.return_trip_started_at = timezone.now()
        booking.save(update_fields=["return_trip_started_at", "updated_at"])
        return BookingService.transition(
            booking,
            Booking.Status.RETURN_FROM_WORKSHOP,
            user,
            "Return delivery started — collect vehicle from workshop",
        )

    @staticmethod
    def _lock_current(booking: Booking) -> Booking:
        """The latest saved booking, locked, so accept, reject and cancel cannot both win."""
        BookingService.expire_stale_requests(booking_id=booking.id)
        return Booking.objects.select_for_update().get(pk=booking.pk)

    @staticmethod
    @transaction.atomic
    def transition(booking: Booking, new_status: str, user, note: str = "") -> Booking:
        saved_status = (
            Booking.objects.select_for_update().values_list("status", flat=True).get(pk=booking.pk)
        )
        if saved_status != booking.status:
            raise ValueError("This booking was just updated. Refresh and try again.")
        allowed = allowed_status_transitions(booking, booking.status)
        if new_status not in allowed:
            raise ValueError(f"Cannot transition from {booking.status} to {new_status}")
        if new_status == Booking.Status.REPAIR_FINISHED and not BookingService._has_approved_repairs(
            booking
        ):
            raise ValueError(
                "Customer must approve at least one repair before you mark the work finished."
            )
        if (
            booking.status == Booking.Status.REPAIR_FINISHED
            and new_status == Booking.Status.WAITING_APPROVAL
            and not BookingService._has_approved_repairs(booking)
        ):
            raise ValueError(
                "Complete repair approval with the customer before sending the final bill."
            )
        if (
            booking.status == Booking.Status.AWAITING_REPAIR_APPROVAL
            and new_status == Booking.Status.WAITING_APPROVAL
            and not booking.inspection_only
        ):
            raise ValueError("The customer has to answer the repair list first.")
        if (
            booking.status == Booking.Status.PAYMENT_PENDING
            and new_status == Booking.Status.WAITING_APPROVAL
            and not booking.bill_change_pending
        ):
            raise ValueError("The bill has not changed.")
        if booking.bill_change_pending and new_status in (
            Booking.Status.COMPLETED,
            Booking.Status.PAID,
        ):
            raise ValueError("The customer must accept the changed bill first.")
        if new_status == Booking.Status.REPAIR_FINISHED:
            from .car_parts import assert_parts_arrived

            assert_parts_arrived(booking)
        from .handover import assert_handover_done

        assert_handover_done(booking, new_status)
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
        if booking.status not in TRAVEL_STATUSES and (booking.trip_share_url or booking.trip_share_leg):
            booking.trip_share_url = ""
            booking.trip_share_leg = ""
            booking.trip_share_updated_at = None
        booking.save()
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status=old,
            to_status=booking.status,
            changed_by=user,
            note=note,
        )
        BookingService.broadcast_status(booking)
        if booking.status in DEAD_STATUSES:
            from apps.payments.earnings import update_earnings
            from apps.payments.refunds import open_refund_for_dead_booking

            open_refund_for_dead_booking(booking)
            update_earnings(booking)
        from .field_runner import field_runner_payload_for_customer, notify_customer_field_runner
        from .leg_assignments import close_finished_legs, maybe_complete_leg_assignment
        from apps.mechanics.workshop_team import is_workshop_colleague

        if booking.status in TRAVEL_STATUSES:
            runner = field_runner_payload_for_customer(booking)
            if runner and (
                is_workshop_colleague(user)
                or booking.status == Booking.Status.RETURN_ON_THE_WAY
            ):
                notify_customer_field_runner(booking, event="on_the_way")
        if (
            booking.service_mode == Booking.ServiceMode.PICKUP
            and booking.status == Booking.Status.ON_THE_WAY_TO_WORKSHOP
        ):
            notify_customer_field_runner(booking, event="to_workshop")
        if (
            requires_doorstep_return(booking)
            and booking.status == Booking.Status.RETURN_FROM_WORKSHOP
        ):
            notify_customer_field_runner(booking, event="return_from_workshop")
        if (
            requires_doorstep_return(booking)
            and booking.status == Booking.Status.RETURN_DELIVERED
        ):
            notify_customer_field_runner(booking, event="return_delivered")
        maybe_complete_leg_assignment(booking, booking.status, user)
        close_finished_legs(booking)
        if (
            booking.status == Booking.Status.RETURN_DELIVERED
            and booking.cancellation_return_pending
        ):
            booking = BookingService.transition(
                booking,
                Booking.Status.CANCELLED,
                user,
                "Vehicle returned after cancellation",
            )
            booking.cancellation_return_pending = False
            booking.save(update_fields=["cancellation_return_pending", "updated_at"])
            return booking
        if booking.status == Booking.Status.REPAIR_FINISHED and booking.customer_id:
            from apps.notifications.services import notify_user

            notify_user(
                booking.customer,
                title="Repairs finished",
                body=(
                    f"{booking.booking_number}: approved repairs are finished. "
                    "The bill will appear when your mechanic sends it."
                ),
                data={"booking_id": booking.id, "event": "repair_finished", "screen": "booking"},
            )
        return booking

    @staticmethod
    def expire_stale_requests(*, booking_id=None) -> int:
        now = timezone.now()
        qs = Booking.active.filter(status=Booking.Status.REQUESTED)
        if booking_id is not None:
            qs = qs.filter(pk=booking_id)
        expired = 0
        for booking in qs.select_related("customer"):
            expires_at = booking.request_expires_at
            if expires_at is None:
                expires_at = booking.created_at + request_timeout_delta()
            if expires_at > now:
                continue
            if BookingService._time_out(booking):
                expired += 1
        return expired

    @staticmethod
    @transaction.atomic
    def _time_out(booking: Booking) -> bool:
        locked = Booking.objects.select_for_update().get(pk=booking.pk)
        if locked.status != Booking.Status.REQUESTED:
            # Accepted, rejected or cancelled while the timer was running.
            return False
        BookingService.transition(
            locked,
            Booking.Status.TIMED_OUT,
            None,
            "No mechanic response in time",
        )
        locked.rejection_reason = "No mechanic response in time"
        locked.save(update_fields=["rejection_reason", "updated_at"])
        from apps.notifications.services import notify_user

        notify_user(
            locked.customer,
            title="Request timed out",
            body=(
                f"{locked.booking_number}: no mechanic accepted in time. "
                "Choose another mechanic to book again."
            ),
            data={
                "booking_id": locked.id,
                "booking_number": locked.booking_number,
                "event": "request_timed_out",
                "screen": "booking",
            },
        )
        return True

    @staticmethod
    @transaction.atomic
    def reject_booking(booking: Booking, mechanic_profile, user, reason: str) -> Booking:
        booking = BookingService._lock_current(booking)
        if booking.status != Booking.Status.REQUESTED:
            raise ValueError("Only a requested booking can be rejected")
        if booking.mechanic_id and booking.mechanic_id != mechanic_profile.id:
            raise ValueError("This request is for another mechanic")
        reason = (reason or "").strip()
        if len(reason) < 3:
            raise ValueError("Enter a reject reason")
        booking.rejection_reason = reason
        booking.save(update_fields=["rejection_reason", "updated_at"])
        booking = BookingService.transition(
            booking,
            Booking.Status.REJECTED,
            user,
            reason,
        )
        from apps.notifications.services import notify_user

        notify_user(
            booking.customer,
            title="Request rejected",
            body=(
                f"{booking.booking_number}: the mechanic declined this request. "
                "Choose another mechanic to book again."
            ),
            data={
                "booking_id": booking.id,
                "booking_number": booking.booking_number,
                "event": "request_rejected",
                "screen": "booking",
            },
        )
        return booking

    @staticmethod
    @transaction.atomic
    def accept_booking(booking: Booking, mechanic_profile, user) -> Booking:
        booking = BookingService._lock_current(booking)
        if booking.status != Booking.Status.REQUESTED:
            raise ValueError("Booking is not available to accept")
        if not mechanic_profile.is_available:
            raise ValueError("Mechanic is not available")
        if booking.vertical == Booking.Vertical.CAR and not mechanic_profile.serves_car:
            raise ValueError("This workshop is not enabled for car service")
        if booking.vertical == Booking.Vertical.BIKE and not mechanic_profile.serves_bike:
            raise ValueError("This mechanic is not enabled for bike service")
        if booking.mechanic_id and booking.mechanic_id != mechanic_profile.id:
            raise ValueError("This request is for another mechanic")
        booking.mechanic = mechanic_profile
        booking.save(update_fields=["mechanic", "updated_at"])
        if booking.service_mode == Booking.ServiceMode.PICKUP:
            BookingService.apply_pickup_logistics(booking)
        return BookingService.transition(booking, Booking.Status.ACCEPTED, user, "Accepted by mechanic")

    @staticmethod
    def _cancel_open_leg_assignments(booking: Booking) -> None:
        from .models import BookingLegAssignment

        open_legs = list(
            BookingLegAssignment.active.filter(
                booking=booking,
                status__in=(
                    BookingLegAssignment.Status.PENDING,
                    BookingLegAssignment.Status.ACTIVE,
                ),
            ).select_related("assigned_user")
        )
        from apps.notifications.services import notify_user

        for assignment in open_legs:
            assignment.status = BookingLegAssignment.Status.CANCELLED
            assignment.save(update_fields=["status", "updated_at"])
            notify_user(
                assignment.assigned_user,
                title="Leg assignment cancelled",
                body=f"{booking.booking_number}: this run was cancelled with the booking.",
                data={"booking_id": booking.id, "leg": assignment.leg},
            )

    @staticmethod
    def _apply_cancellation_fee(booking: Booking, *, charge_customer: bool) -> Booking:
        """The fee applies only when the customer backs out of an accepted job."""
        fee = cancellation_fee_amount(booking.vertical)
        if fee <= 0 or not charge_customer or booking.status == Booking.Status.REQUESTED:
            booking.cancellation_fee = Decimal("0")
            booking.save(update_fields=["cancellation_fee", "updated_at"])
            return BookingService.recalculate_totals(booking)
        already = booking.estimate_items.filter(
            item_type=EstimateLineItem.ItemType.OTHER,
            description=CANCELLATION_FEE_LABEL,
            is_deleted=False,
        ).exists()
        if not already:
            EstimateLineItem.objects.create(
                booking=booking,
                item_type=EstimateLineItem.ItemType.OTHER,
                description=CANCELLATION_FEE_LABEL,
                quantity=1,
                unit_price=fee,
                total_price=fee,
            )
        booking.cancellation_fee = fee
        booking.save(update_fields=["cancellation_fee", "updated_at"])
        return BookingService.recalculate_totals(booking)

    @staticmethod
    def _prepare_cancel_return(booking: Booking, user) -> Booking:
        booking.cancellation_return_pending = True
        update_fields = ["cancellation_return_pending", "updated_at"]
        if (
            booking.service_mode == Booking.ServiceMode.PICKUP
            and booking.drop_mode in ("", None)
        ):
            booking.drop_mode = Booking.DropMode.RETURN_TO_PICKUP
            update_fields.append("drop_mode")
            if booking.mechanic_id:
                booking.drop_distance_km, booking.drop_fee = return_trip_charge(booking)
                update_fields.extend(["drop_distance_km", "drop_fee"])
        booking.updated_by = user
        update_fields.append("updated_by")
        booking.save(update_fields=update_fields)
        BookingService.recalculate_totals(booking)
        booking.refresh_from_db()
        if requires_doorstep_return(booking):
            return BookingService.transition(
                booking,
                Booking.Status.RETURN_FROM_WORKSHOP,
                user,
                "Cancellation return started — return the vehicle to the customer",
            )
        return booking

    @staticmethod
    def _notify_cancellation(booking: Booking, actor, *, returning: bool) -> None:
        from apps.notifications.services import notify_user

        reason = booking.cancellation_reason or "Cancelled"
        fee_note = ""
        if booking.cancellation_fee and booking.cancellation_fee > 0:
            fee_note = f" Cancellation fee ₹{booking.cancellation_fee}."
        elif booking.total_amount > 0 and actor and actor.id == booking.customer_id:
            fee_note = f" The customer pays ₹{booking.total_amount}."
        return_note = " Return the vehicle to the customer." if returning else ""
        body = f"{booking.booking_number}: {reason}.{fee_note}{return_note}"
        data = {
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "event": "booking_cancelled",
            "screen": "booking",
        }
        if actor and actor.id == booking.customer_id:
            if booking.mechanic_id:
                notify_user(
                    booking.mechanic.user,
                    title="Booking cancelled",
                    body=body,
                    data=data,
                )
            return
        notify_user(
            booking.customer,
            title="Booking cancelled",
            body=body,
            data=data,
        )

    @staticmethod
    @transaction.atomic
    def cancel_booking(
        booking: Booking, user, reason: str, agreed_total: Decimal | None = None
    ) -> Booking:
        """`agreed_total` is the cost the customer saw. If it has changed since, they are asked again."""
        from apps.mechanics.workshop_team import is_workshop_colleague

        from .access import is_booking_owner

        booking = BookingService._lock_current(booking)
        if booking.cancellation_return_pending:
            raise ValueError("This booking is already waiting for the vehicle to be returned")
        if booking.status in (
            Booking.Status.CANCELLED,
            Booking.Status.REJECTED,
            Booking.Status.TIMED_OUT,
            Booking.Status.CLOSED,
            Booking.Status.PAID,
            Booking.Status.PAYMENT_PENDING,
            Booking.Status.COMPLETED,
            Booking.Status.RETURN_FROM_WORKSHOP,
            Booking.Status.RETURN_ON_THE_WAY,
            Booking.Status.RETURN_DELIVERED,
        ):
            raise ValueError("This booking can no longer be cancelled")

        is_customer = user.role == "customer" and booking.customer_id == user.id
        is_owner = user.role == "mechanic" and is_booking_owner(user, booking)
        is_admin = user.role in ("admin", "super_admin") or user.is_staff
        if user.role == "mechanic" and is_workshop_colleague(user):
            raise ValueError("Workshop colleagues cannot cancel this booking")
        if not (is_customer or is_owner or is_admin):
            raise ValueError("You cannot cancel this booking")

        reason = (reason or "").strip()
        if booking.status == Booking.Status.REQUESTED:
            if not is_customer and not is_admin:
                raise ValueError("Only the customer can cancel a requested booking")
            if len(reason) < 3:
                reason = "Cancelled by customer"
        else:
            if booking.status not in AFTER_ACCEPT_CANCEL_STATUSES:
                raise ValueError("This booking can no longer be cancelled")
            if len(reason) < 3:
                raise ValueError("Enter a cancel reason")

        if is_customer and agreed_total is not None:
            now_costs = Decimal(cancellation_quote(booking, user)["total"])
            if now_costs != agreed_total:
                raise ValueError(f"Cancelling now costs ₹{now_costs}. Check it and confirm again.")

        returning = vehicle_in_workshop_possession(booking)
        from .car_cancel import cancel_is_charged, write_cancel_bill

        customer_pays = is_customer and cancel_is_charged(booking)
        if customer_pays:
            write_cancel_bill(booking, user)
        booking.cancellation_reason = reason
        booking.cancelled_by = user
        booking.bill_change_pending = False
        if not returning:
            # Nobody collected the vehicle, so there is no trip to charge for.
            booking.pickup_fee = Decimal("0")
        booking.save(
            update_fields=[
                "cancellation_reason",
                "cancelled_by",
                "bill_change_pending",
                "pickup_fee",
                "updated_at",
            ]
        )
        BookingService._apply_cancellation_fee(booking, charge_customer=is_customer)
        booking.refresh_from_db()
        BookingService._cancel_open_leg_assignments(booking)
        from .car_parts import cancel_ordered_parts

        cancel_ordered_parts(booking, customer_pays=customer_pays)

        if returning:
            booking = BookingService._prepare_cancel_return(booking, user)
        else:
            booking = BookingService.transition(
                booking,
                Booking.Status.CANCELLED,
                user,
                reason,
            )
        BookingService._notify_cancellation(booking, user, returning=returning)
        return booking

    @staticmethod
    @transaction.atomic
    def complete_cancellation_return(booking: Booking, user) -> Booking:
        from .access import is_booking_owner

        if not (is_booking_owner(user, booking) or user.role in ("admin", "super_admin") or user.is_staff):
            raise ValueError("Only the workshop owner can confirm the vehicle was returned")
        if not booking.cancellation_return_pending:
            raise ValueError("This booking is not waiting for a cancellation return")
        if requires_doorstep_return(booking):
            raise ValueError("Finish the doorstep return delivery to close this cancellation")
        booking = BookingService.transition(
            booking,
            Booking.Status.CANCELLED,
            user,
            "Vehicle returned after cancellation",
        )
        booking.cancellation_return_pending = False
        booking.save(update_fields=["cancellation_return_pending", "updated_at"])
        from apps.notifications.services import notify_user

        notify_user(
            booking.customer,
            title="Booking cancelled",
            body=f"{booking.booking_number}: the vehicle was returned and the booking is cancelled.",
            data={
                "booking_id": booking.id,
                "booking_number": booking.booking_number,
                "event": "booking_cancelled",
                "screen": "booking",
            },
        )
        return booking

    @staticmethod
    def nearby_open_requests(mechanic_profile, radius_km=None):
        from django.db.models import Q

        BookingService.expire_stale_requests()
        radius_km = radius_km or mechanic_profile.service_radius_km
        car_radius_km = max(radius_km, settings.CAR_SEARCH_RADIUS_KM)
        position = mechanic_profile.position
        has_base = mechanic_profile.base_latitude and mechanic_profile.base_longitude
        if not position:
            return []
        # Open pool jobs, plus requests preferred for this mechanic
        qs = Booking.active.filter(status=Booking.Status.REQUESTED).filter(
            Q(mechanic__isnull=True) | Q(mechanic=mechanic_profile)
        )
        results = []
        for b in qs.select_related("customer", "bike", "car", "mechanic"):
            if b.vertical == Booking.Vertical.CAR and not mechanic_profile.serves_car:
                continue
            if b.vertical == Booking.Vertical.BIKE and not mechanic_profile.serves_bike:
                continue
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
                dist = haversine_km(*position, b.latitude, b.longitude)
            limit = car_radius_km if b.vertical == Booking.Vertical.CAR else radius_km
            if dist <= limit or preferred:
                results.append((b, dist))
        results.sort(key=lambda x: (0 if x[0].mechanic_id == mechanic_profile.id else 1, x[1]))
        return results

    @staticmethod
    def _has_approved_repairs(booking: Booking) -> bool:
        return booking.repair_options.filter(
            is_deleted=False,
            customer_decision=BookingRepairOption.Decision.APPROVED,
        ).exists()

    @staticmethod
    @transaction.atomic
    def set_estimate(booking: Booking, items: list[dict], user) -> Booking:
        if booking.status == Booking.Status.IN_SERVICE:
            if not BookingService._has_approved_repairs(booking):
                raise ValueError(
                    "Send the inspection list on Repair approval and get customer choices before the final bill."
                )
            raise ValueError(
                "Mark Repair finished after the approved work, then send the bill."
            )
        if booking.status not in (
            Booking.Status.REPAIR_FINISHED,
            Booking.Status.WAITING_APPROVAL,
            Booking.Status.PAYMENT_PENDING,
        ):
            raise ValueError("The final bill can be sent only after repairs are marked finished.")
        bill_already_sent = booking.status in BILL_SENT_STATUSES
        previous_total = booking.total_amount
        if bill_already_sent:
            assert_no_reported_payment(booking)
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
        if booking.status == Booking.Status.REPAIR_FINISHED:
            approved = booking.repair_options.filter(
                is_deleted=False,
                customer_decision=BookingRepairOption.Decision.APPROVED,
            )
            if approved.exists() and not items:
                for opt in approved:
                    for line in approved_work_lines(opt):
                        EstimateLineItem.objects.create(booking=booking, created_by=user, **line)
                BookingService.recalculate_totals(booking)
            BookingService.transition(
                booking,
                Booking.Status.WAITING_APPROVAL,
                user,
                "Estimate submitted",
            )
            if booking.accepted_bill:
                # A bill was already sent once and pulled back: compare the new one with it.
                BookingService._after_sent_bill_edit(booking, user, previous_total)
            elif not BookingService._ask_if_above_approved(booking, user, approved):
                remember_accepted_bill(booking)
        elif bill_already_sent:
            BookingService._after_sent_bill_edit(booking, user, previous_total)
        return booking

    @staticmethod
    @transaction.atomic
    def adjust_bill(
        booking: Booking,
        user,
        *,
        items: list[dict] | None = None,
        pickup_fee: Decimal | None = None,
        drop_fee: Decimal | None = None,
        discount_amount: Decimal | None = None,
    ) -> Booking:
        if booking.status not in BILL_EDIT_STATUSES:
            raise ValueError("Bill can only be edited before payment is completed.")
        bill_already_sent = booking.status in BILL_SENT_STATUSES
        previous_total = booking.total_amount
        if bill_already_sent:
            assert_no_reported_payment(booking)
        if items is not None:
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
        update_fields: list[str] = []
        if pickup_fee is not None:
            if booking.service_mode != Booking.ServiceMode.PICKUP:
                raise ValueError("Pickup fee applies only to pickup bookings.")
            booking.pickup_fee = pickup_fee
            update_fields.append("pickup_fee")
        if drop_fee is not None:
            if booking.service_mode != Booking.ServiceMode.PICKUP:
                raise ValueError("Drop fee applies only to pickup bookings.")
            booking.drop_fee = drop_fee
            update_fields.append("drop_fee")
        if discount_amount is not None:
            booking.discount_amount = discount_amount
            update_fields.append("discount_amount")
        if update_fields:
            booking.updated_by = user
            update_fields.extend(["updated_by", "updated_at"])
            booking.save(update_fields=update_fields)
        BookingService.recalculate_totals(booking)
        if bill_already_sent:
            BookingService._after_sent_bill_edit(booking, user, previous_total)
        return booking

    @staticmethod
    def _ask_if_above_approved(booking: Booking, user, approved) -> bool:
        """A first bill above the repairs the customer approved needs their yes before payment."""
        from apps.notifications.services import notify_user

        work = sum((option.line_total for option in approved), Decimal("0"))
        approved_total = bill_total(booking, work)[2]
        if booking.total_amount <= approved_total:
            return False
        booking.accepted_bill = {"total": str(approved_total)}
        booking.bill_change_pending = True
        booking.save(update_fields=["accepted_bill", "bill_change_pending", "updated_at"])
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status=booking.status,
            to_status=booking.status,
            changed_by=user,
            note=(
                f"Bill ₹{booking.total_amount} is above the approved ₹{approved_total} "
                "— waiting for customer approval"
            ),
        )
        BookingService.broadcast_status(booking)
        notify_user(
            booking.customer,
            title="Bill is higher than you approved",
            body=(
                f"{booking.booking_number}: the bill is ₹{booking.total_amount}; the repairs you "
                f"approved come to ₹{approved_total}. Review and accept it before paying."
            ),
            data={
                "booking_id": booking.id,
                "booking_number": booking.booking_number,
                "event": "bill_changed",
                "screen": "billing",
            },
        )
        return True

    @staticmethod
    def _after_sent_bill_edit(booking: Booking, user, previous_total: Decimal) -> None:
        """A higher bill (or a new item) goes back to the customer; a lower one only notifies."""
        from apps.notifications.services import notify_user

        accepted = booking.accepted_bill or {}
        # Bills sent before this feature have no snapshot: compare with the total before the edit.
        accepted_total = Decimal(str(accepted.get("total", previous_total)))
        accepted_items = accepted.get("items")
        raised = booking.total_amount > accepted_total
        added = accepted_items is not None and bool(
            set(bill_item_keys(booking)) - set(accepted_items)
        )
        needs_approval = raised or added
        if not accepted:
            booking.accepted_bill = {"total": str(accepted_total)}
        booking.bill_change_pending = needs_approval
        booking.updated_by = user
        booking.save(
            update_fields=["accepted_bill", "bill_change_pending", "updated_by", "updated_at"]
        )
        if needs_approval and booking.status == Booking.Status.PAYMENT_PENDING:
            BookingService.transition(
                booking,
                Booking.Status.WAITING_APPROVAL,
                user,
                "Bill changed — waiting for customer approval",
            )
        elif needs_approval:
            BookingStatusHistory.objects.create(
                booking=booking,
                from_status=booking.status,
                to_status=booking.status,
                changed_by=user,
                note=f"Bill changed to ₹{booking.total_amount} — waiting for customer approval",
            )
            BookingService.broadcast_status(booking)
        else:
            remember_accepted_bill(booking)
        notify_user(
            booking.customer,
            title="Bill changed — review again" if needs_approval else "Bill updated",
            body=(
                f"{booking.booking_number}: the bill changed from ₹{accepted_total} to "
                f"₹{booking.total_amount}. Review and accept it before paying."
                if needs_approval
                else f"{booking.booking_number}: your mechanic updated the bill. "
                f"The total is now ₹{booking.total_amount}."
            ),
            data={
                "booking_id": booking.id,
                "booking_number": booking.booking_number,
                "event": "bill_changed" if needs_approval else "bill_adjusted",
                "screen": "billing",
            },
        )

    @staticmethod
    @transaction.atomic
    def approve_changed_bill(booking: Booking, user) -> Booking:
        booking = Booking.active.select_for_update().get(pk=booking.pk)
        if booking.customer_id != user.id:
            raise ValueError("Only the customer can accept the bill")
        if not booking.bill_change_pending:
            raise ValueError("There is no changed bill to accept")
        if booking.status != Booking.Status.WAITING_APPROVAL or booking.cancellation_return_pending:
            raise ValueError("This bill can no longer be accepted")
        booking.bill_change_pending = False
        booking.updated_by = user
        booking.save(update_fields=["bill_change_pending", "updated_by", "updated_at"])
        remember_accepted_bill(booking)
        BookingStatusHistory.objects.create(
            booking=booking,
            from_status=booking.status,
            to_status=booking.status,
            changed_by=user,
            note=f"Customer accepted the changed bill of ₹{booking.total_amount}",
        )
        BookingService.broadcast_status(booking)
        if booking.mechanic_id:
            from apps.notifications.services import notify_user

            notify_user(
                booking.mechanic.user,
                title="Changed bill accepted",
                body=f"{booking.booking_number}: the customer accepted ₹{booking.total_amount}.",
                data={
                    "booking_id": booking.id,
                    "booking_number": booking.booking_number,
                    "event": "bill_change_accepted",
                    "screen": "billing",
                },
            )
        return booking

    @staticmethod
    @transaction.atomic
    def create_inspection_bill(booking: Booking, user) -> Booking:
        """Customer deferred every repair: charge only the inspection (plus pickup/return)."""
        from apps.notifications.services import notify_user

        fee = inspection_fee_amount()
        booking.estimate_items.filter(is_deleted=False).update(is_deleted=True)
        EstimateLineItem.objects.create(
            booking=booking,
            item_type=EstimateLineItem.ItemType.OTHER,
            description=INSPECTION_FEE_LABEL,
            quantity=1,
            unit_price=fee,
            total_price=fee,
            created_by=user,
        )
        booking.inspection_only = True
        booking.save(update_fields=["inspection_only", "updated_at"])
        BookingService.recalculate_totals(booking)
        booking = BookingService.transition(
            booking,
            Booking.Status.WAITING_APPROVAL,
            user,
            "All repairs deferred — inspection fee billed",
        )
        remember_accepted_bill(booking)
        data = {
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "event": "inspection_bill_ready",
            "screen": "billing",
        }
        notify_user(
            booking.customer,
            title="Inspection bill ready",
            body=(
                f"{booking.booking_number}: no repairs will be done now. "
                f"Pay the inspection bill of ₹{booking.total_amount} to get your vehicle back."
            ),
            data=data,
        )
        if booking.mechanic_id:
            notify_user(
                booking.mechanic.user,
                title="Customer deferred all repairs",
                body=(
                    f"{booking.booking_number}: do not start repairs. "
                    "An inspection-fee bill was sent to the customer."
                ),
                data={**data, "event": "repairs_all_deferred", "screen": "booking"},
            )
        return booking
