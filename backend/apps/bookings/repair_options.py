"""Inspection repair list — customer approves which jobs to do now."""

from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.notifications.services import notify_user

from .access import can_submit_estimate
from .models import Booking, BookingRepairOption


@transaction.atomic
def submit_repair_proposal(booking: Booking, items: list[dict], user) -> Booking:
    if not can_submit_estimate(user, booking):
        raise ValueError("Only the workshop owner can submit repair options")
    if booking.status not in (Booking.Status.IN_SERVICE, Booking.Status.AWAITING_REPAIR_APPROVAL):
        raise ValueError("Repair options can be submitted while the vehicle is in service")
    if not items:
        raise ValueError("Add at least one recommended repair")
    booking.repair_options.filter(is_deleted=False).update(is_deleted=True)
    # A new list starts a new bill.
    booking.inspection_only = False
    booking.accepted_bill = {}
    booking.bill_change_pending = False
    booking.save(
        update_fields=["inspection_only", "accepted_bill", "bill_change_pending", "updated_at"]
    )
    from .car_parts import assert_ordered_parts_listed, put_parts_on_list, take_parts_off_list

    take_parts_off_list(booking)
    for raw in items:
        work_type = raw.get("work_type") or BookingRepairOption.WorkType.CUSTOM
        option = BookingRepairOption.objects.create(
            booking=booking,
            work_type=work_type,
            description=(raw.get("description") or "").strip()[:255],
            labour_amount=Decimal(str(raw.get("labour_amount") or 0)),
            parts_amount=Decimal(str(raw.get("parts_amount") or 0)),
            customer_decision=BookingRepairOption.Decision.PENDING,
            created_by=user,
        )
        put_parts_on_list(booking, option, raw.get("car_part_ids") or [])
    assert_ordered_parts_listed(booking)
    from .services import BookingService

    if booking.status == Booking.Status.IN_SERVICE:
        BookingService.transition(
            booking,
            Booking.Status.AWAITING_REPAIR_APPROVAL,
            user,
            "Repair options sent to customer",
        )
    count = booking.repair_options.filter(is_deleted=False).count()
    notify_user(
        booking.customer,
        title="Repair approval needed",
        body=(
            f"{booking.booking_number} — {count} recommended job(s). "
            "Open the app and choose Do now vs Do later."
        ),
        data={
            "booking_id": booking.id,
            "booking_number": booking.booking_number,
            "event": "repair_approval_required",
            "screen": "work-approval",
        },
    )
    return booking


@transaction.atomic
def decide_repair_options(
    booking: Booking, decisions: list[dict], user, self_collect: list[int] | None = None
) -> Booking:
    if booking.customer_id != user.id:
        raise ValueError("Only the customer can approve repair options")
    if booking.status != Booking.Status.AWAITING_REPAIR_APPROVAL:
        raise ValueError("No repair list waiting for your approval")
    option_map = {
        o.id: o
        for o in booking.repair_options.filter(is_deleted=False, customer_decision=BookingRepairOption.Decision.PENDING)
    }
    if not option_map:
        raise ValueError("Nothing to approve — ask the mechanic to resend the list")
    if self_collect:
        from .car_parts import customer_collects

        customer_collects(booking, self_collect)
        for option in option_map.values():
            option.refresh_from_db()
    approved = 0
    now = timezone.now()
    for row in decisions:
        oid = row.get("id")
        action = row.get("decision")
        if oid not in option_map:
            continue
        opt = option_map[oid]
        if action == "approve":
            opt.customer_decision = BookingRepairOption.Decision.APPROVED
            approved += 1
        elif action == "defer":
            opt.customer_decision = BookingRepairOption.Decision.DEFERRED
        else:
            raise ValueError("Each item needs decision approve or defer")
        opt.decided_at = now
        opt.decided_by = user
        opt.save(update_fields=["customer_decision", "decided_at", "decided_by", "updated_at"])
    from .services import BookingService

    if approved < 1:
        still_pending = any(
            o.customer_decision == BookingRepairOption.Decision.PENDING for o in option_map.values()
        )
        if still_pending:
            raise ValueError("Choose Do now or Do later for every repair on the list")
        return BookingService.create_inspection_bill(booking, user)

    BookingService.transition(
        booking,
        Booking.Status.IN_SERVICE,
        user,
        f"Customer approved {approved} repair(s)",
    )
    if booking.mechanic_id and booking.mechanic.user_id:
        notify_user(
            booking.mechanic.user,
            title="Customer approved repairs",
            body=f"{approved} job(s) approved on {booking.booking_number} — you can start work.",
            data={
                "booking_id": booking.id,
                "event": "repair_approved",
                "screen": "work-approval",
            },
        )
    return booking