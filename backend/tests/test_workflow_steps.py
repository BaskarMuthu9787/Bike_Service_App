"""Workflow plan, steps 1-9. One section per step; run one with e.g. `pytest -k step6`."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.bookings.models import Booking, BookingMedia, HandoverRecord
from apps.bookings.tasks import run_due_booking_timers
from apps.mechanics.models import MechanicWorkshopMember
from apps.notifications.models import Notification
from apps.payments.models import Payment, PaymentDispute, RefundRequest
from conftest import (
    accept_pickup_booking,
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
    booking_payload,
    complete_handover,
    create_pickup_booking,
    latest_handover_otp,
    set_status,
    submit_handover,
)

pytestmark = pytest.mark.django_db

PICKUP_TO_WORKSHOP = ("on_the_way", "vehicle_picked_up", "on_the_way_to_workshop", "in_service")


# ---------------------------------------------------------------- helpers


def post(user, path, body=None):
    return auth_client(user).post(f"/api/v1/{path}", body or {}, format="json")


def alert(user, event):
    return Notification.objects.filter(user=user, data__event=event).first()


def labour(price, description="Labour"):
    return {
        "item_type": "labour",
        "description": description,
        "quantity": 1,
        "unit_price": str(price),
    }


def start_upi(customer, booking, purpose="final"):
    return post(
        customer,
        "payments/upi/init/",
        {"booking_id": booking.id, "purpose": purpose, "channel": "gpay"},
    )


def report_upi(customer, booking, purpose="final"):
    started = start_upi(customer, booking, purpose)
    assert started.status_code == 201, started.data
    payment_id = started.data["payment"]["id"]
    reported = post(customer, "payments/upi/report/", {"payment_id": payment_id})
    assert reported.status_code == 200, reported.data
    return Payment.objects.get(pk=payment_id)


def pay_upi(customer, mechanic_user, booking, purpose="final"):
    payment = report_upi(customer, booking, purpose)
    confirmed = post(mechanic_user, "payments/upi/confirm/", {"payment_id": payment.id})
    assert confirmed.status_code == 200, confirmed.data
    booking.refresh_from_db()
    payment.refresh_from_db()
    return payment


def send_repair_list(mechanic_user, booking):
    sent = post(
        mechanic_user,
        f"bookings/{booking.id}/repair-proposal/",
        {
            "items": [
                {"work_type": "oil_change", "labour_amount": "250", "parts_amount": "400"},
                {"work_type": "air_filter", "labour_amount": "100", "parts_amount": "150"},
            ]
        },
    )
    assert sent.status_code == 200, sent.data
    return [option["id"] for option in sent.data["repair_options"]]


def decide(customer, booking, choices):
    return post(
        customer,
        f"bookings/{booking.id}/decide-repairs/",
        {"decisions": [{"id": i, "decision": d} for i, d in choices]},
    )


@pytest.fixture
def billed(booking, mechanic_user, customer):
    """Workshop visit with a ₹1,000 labour bill sent to the customer (total ₹1,230)."""
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
    sent = post(mechanic_user, f"bookings/{booking.id}/estimate/", {"items": [labour(1000)]})
    assert sent.status_code == 200, sent.data
    # ₹1,000 is above the ₹650 of approved repairs, so the customer accepts it first.
    assert post(customer, f"bookings/{booking.id}/approve-bill/").status_code == 200
    booking.refresh_from_db()
    assert booking.total_amount == Decimal("1230.00")
    return booking


@pytest.fixture
def pickup(api_client, customer, bike, mechanic, mechanic_user, mock_road_route):
    return accept_pickup_booking(
        mechanic_user, create_pickup_booking(api_client, customer, bike, mechanic)
    )


# ---------------------------------------------------------------- step 1


def test_step1_reject_then_book_another_mechanic(booking, customer, mechanic, mechanic_user, bike):
    rejected = post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "Workshop full"})
    assert rejected.data["status"] == "rejected"
    assert alert(customer, "request_rejected")
    again = auth_client(customer).post(
        "/api/v1/bookings/", booking_payload(bike, preferred_mechanic=mechanic.id), format="json"
    )
    assert again.status_code == 201


def test_step1_timer_expires_request_without_anyone_opening_it(booking, customer, mechanic_user):
    Booking.objects.filter(pk=booking.pk).update(
        request_expires_at=timezone.now() - timedelta(minutes=1)
    )
    assert run_due_booking_timers()["timed_out"] == 1
    booking.refresh_from_db()
    assert booking.status == Booking.Status.TIMED_OUT
    assert alert(customer, "request_timed_out")
    assert post(mechanic_user, f"bookings/{booking.id}/accept/").status_code == 400


# ---------------------------------------------------------------- step 2


def test_step2_customer_cancel_after_accept_needs_reason_and_charges_fee(
    booking, customer, mechanic_user
):
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    assert post(customer, f"bookings/{booking.id}/cancel/").status_code == 400
    done = post(customer, f"bookings/{booking.id}/cancel/", {"reason": "Plans changed"})
    assert done.data["status"] == "cancelled"
    assert Decimal(done.data["cancellation_fee"]) == Decimal("99.00")
    assert alert(mechanic_user, "booking_cancelled")


def test_step2_customer_is_not_charged_when_mechanic_cancels(booking, customer, mechanic_user):
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    done = post(mechanic_user, f"bookings/{booking.id}/cancel/", {"reason": "Tools broken"})
    assert done.data["status"] == "cancelled"
    assert Decimal(done.data["cancellation_fee"]) == 0
    assert alert(customer, "booking_cancelled")


def test_step2_picked_up_vehicle_is_returned_before_cancelled(pickup, customer, mechanic_user):
    client = auth_client(mechanic_user)
    for status in ("on_the_way", "vehicle_picked_up"):
        assert set_status(client, pickup.id, status).status_code == 200
    post(customer, f"bookings/{pickup.id}/cancel/", {"reason": "Please return it"})
    pickup.refresh_from_db()
    assert pickup.status == Booking.Status.RETURN_FROM_WORKSHOP
    for status in ("return_on_the_way", "return_delivered"):
        assert set_status(client, pickup.id, status).status_code == 200
    pickup.refresh_from_db()
    assert pickup.status == Booking.Status.CANCELLED


# ---------------------------------------------------------------- step 3


def test_step3_preview_shows_fee_and_advance(customer, mechanic, mock_road_route):
    def preview(mode):
        return auth_client(customer).get(
            "/api/v1/bookings/price-preview/",
            {"mechanic_id": mechanic.id, "lat": "13.0", "lng": "80.2", "service_mode": mode},
        ).data

    pickup = preview("pickup")
    assert Decimal(pickup["pickup_distance_km"]) == 5
    assert Decimal(pickup["pickup_fee"]) == 20
    assert Decimal(pickup["advance_amount"]) > 0
    visit = preview("workshop_visit")
    assert Decimal(visit["pickup_fee"]) == 0
    assert Decimal(visit["advance_amount"]) > 0


# ---------------------------------------------------------------- step 4


def test_step4_all_deferred_visit_pays_inspection_and_closes(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    ids = send_repair_list(mechanic_user, booking)
    done = decide(customer, booking, [(i, "defer") for i in ids])
    assert done.status_code == 200, done.data
    assert done.data["status"] == "waiting_approval"
    assert done.data["inspection_only"] is True
    assert [row["description"] for row in done.data["estimate_items"]] == ["Inspection fee"]
    assert Decimal(done.data["total_amount"]) == Decimal("121.77")  # 99 + 18% GST + 5% fee
    assert alert(customer, "inspection_bill_ready").data["screen"] == "billing"

    pay_upi(customer, mechanic_user, booking)
    assert booking.status == Booking.Status.CLOSED
    assert alert(mechanic_user, "inspection_bill_paid")


def test_step4_all_deferred_pickup_pays_then_vehicle_goes_back(pickup, customer, mechanic_user):
    client = auth_client(mechanic_user)
    for status in PICKUP_TO_WORKSHOP:
        assert set_status(client, pickup.id, status).status_code == 200
    ids = send_repair_list(mechanic_user, pickup)
    assert decide(customer, pickup, [(i, "defer") for i in ids]).status_code == 200
    assert start_upi(customer, pickup).status_code == 400  # return option first
    post(customer, f"bookings/{pickup.id}/return-preference/", {"drop_mode": "return_to_pickup"})
    pay_upi(customer, mechanic_user, pickup)
    assert pickup.status == Booking.Status.PAID
    assert post(mechanic_user, f"bookings/{pickup.id}/start-return-trip/").status_code == 200
    for status in ("return_on_the_way", "return_delivered", "closed"):
        assert set_status(client, pickup.id, status).status_code == 200


def test_step4_mixed_choice_keeps_repair_path(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    first, second = send_repair_list(mechanic_user, booking)
    done = decide(customer, booking, [(first, "approve"), (second, "defer")])
    assert done.data["status"] == "in_service"
    assert done.data["inspection_only"] is False


def test_step4_unanswered_job_is_not_treated_as_deferred(booking, customer, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    first, _ = send_repair_list(mechanic_user, booking)
    assert decide(customer, booking, [(first, "defer")]).status_code == 400
    booking.refresh_from_db()
    assert booking.status == Booking.Status.AWAITING_REPAIR_APPROVAL
    assert booking.repair_options.filter(customer_decision="deferred").count() == 0


def test_step4_owner_cannot_skip_the_customer_answer(booking, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    send_repair_list(mechanic_user, booking)
    client = auth_client(mechanic_user)
    assert set_status(client, booking.id, "waiting_approval").status_code == 400


# ---------------------------------------------------------------- step 5


def test_step5_raised_bill_blocks_pay_until_customer_accepts(billed, customer, mechanic_user):
    raised = post(
        mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"items": [labour(1500)]}
    )
    assert raised.data["bill_change_pending"] is True
    assert raised.data["status"] == "waiting_approval"
    assert alert(customer, "bill_changed").data["screen"] == "billing"
    assert start_upi(customer, billed).status_code == 400
    order = {"booking_id": billed.id, "purpose": "final"}
    assert post(customer, "payments/create-order/", order).status_code == 400

    accepted = post(customer, f"bookings/{billed.id}/approve-bill/")
    assert accepted.status_code == 200, accepted.data
    pay_upi(customer, mechanic_user, billed)
    assert billed.status == Booking.Status.CLOSED
    assert billed.advance_paid == Decimal("1845.00")


def test_step5_payment_pending_goes_back_to_waiting_approval(billed, mechanic_user):
    client = auth_client(mechanic_user)
    assert set_status(client, billed.id, "completed").data["status"] == "payment_pending"
    raised = post(
        mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"items": [labour(1500)]}
    )
    assert raised.data["status"] == "waiting_approval"
    for status in ("completed", "paid"):  # owner cannot push it through either
        assert set_status(client, billed.id, status).status_code == 400


def test_step5_new_item_needs_approval_even_if_total_is_not_higher(billed, mechanic_user):
    changed = post(
        mechanic_user,
        f"bookings/{billed.id}/adjust-bill/",
        {"items": [labour(500), labour(400, "Chain cleaning")]},
    )
    assert changed.data["bill_change_pending"] is True


def test_step5_resending_the_estimate_cannot_bypass_approval(billed, mechanic_user):
    resent = post(mechanic_user, f"bookings/{billed.id}/estimate/", {"items": [labour(1500)]})
    assert resent.data["bill_change_pending"] is True


def test_step5_lower_bill_only_notifies(billed, customer, mechanic_user):
    lowered = post(
        mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"discount_amount": "100"}
    )
    assert lowered.data["bill_change_pending"] is False
    assert alert(customer, "bill_adjusted")
    assert start_upi(customer, billed).status_code == 201


def test_step5_undoing_the_raise_unlocks_payment(billed, mechanic_user):
    path = f"bookings/{billed.id}/adjust-bill/"
    assert post(mechanic_user, path, {"items": [labour(1500)]}).data["bill_change_pending"] is True
    assert post(mechanic_user, path, {"items": [labour(1000)]}).data["bill_change_pending"] is False


def test_step5_customers_own_return_choice_is_not_a_raise(pickup, customer, mechanic_user):
    client = auth_client(mechanic_user)
    for status in PICKUP_TO_WORKSHOP:
        set_status(client, pickup.id, status)
    approve_repairs_and_finish(mechanic_user, customer, pickup)
    post(mechanic_user, f"bookings/{pickup.id}/estimate/", {"items": [labour(600)]})
    post(customer, f"bookings/{pickup.id}/return-preference/", {"drop_mode": "return_to_pickup"})
    lowered = post(
        mechanic_user, f"bookings/{pickup.id}/adjust-bill/", {"discount_amount": "5"}
    )
    assert lowered.data["bill_change_pending"] is False


def test_step5_bill_is_frozen_while_a_payment_is_reported(billed, customer, mechanic_user):
    report_upi(customer, billed)
    blocked = post(
        mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"items": [labour(1500)]}
    )
    assert blocked.status_code == 400


def test_step5_old_amount_counts_as_part_payment(billed, customer, mechanic_user):
    started = start_upi(customer, billed).data["payment"]  # QR for ₹1,230
    post(mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"items": [labour(1500)]})
    post(customer, f"bookings/{billed.id}/approve-bill/")
    post(customer, "payments/upi/report/", {"payment_id": started["id"]})
    post(mechanic_user, "payments/upi/confirm/", {"payment_id": started["id"]})
    billed.refresh_from_db()
    assert billed.status == Booking.Status.WAITING_APPROVAL
    assert billed.amount_due == Decimal("615.00")


def test_step5_bill_fields_cannot_be_patched_directly(billed, customer, mechanic_user):
    for user in (customer, mechanic_user):
        auth_client(user).patch(
            f"/api/v1/bookings/{billed.id}/",
            {"discount_amount": "1200", "pickup_fee": "0", "bill_change_pending": False},
            format="json",
        )
        billed.refresh_from_db()
        assert billed.discount_amount == 0


def test_step5_only_the_customer_can_accept(billed, other_customer, mechanic_user):
    post(mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"items": [labour(1500)]})
    path = f"bookings/{billed.id}/approve-bill/"
    assert post(mechanic_user, path).status_code == 403
    assert post(other_customer, path).status_code == 404


# ---------------------------------------------------------------- step 6


def test_step6_reject_refund_cycle(booking, customer, mechanic_user):
    advance = pay_upi(customer, mechanic_user, booking, "advance")
    rejected = post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    assert rejected.status_code == 200
    refund = RefundRequest.objects.get(booking=booking)
    assert (refund.amount, refund.status) == (advance.amount, "due")
    assert alert(customer, "refund_due") and alert(mechanic_user, "refund_due")

    sent_path, received_path = f"payments/refunds/{refund.id}/sent/", f"payments/refunds/{refund.id}/received/"
    assert post(customer, received_path).status_code == 400  # not sent yet
    assert post(mechanic_user, sent_path, {"reference": "UTR123"}).data["status"] == "sent"
    assert alert(customer, "refund_sent")
    assert post(customer, received_path).data["status"] == "confirmed"
    advance.refresh_from_db()
    assert advance.status == Payment.Status.REFUNDED
    assert advance.refund_amount == advance.amount


def test_step6_timeout_also_refunds(booking, customer, mechanic_user):
    pay_upi(customer, mechanic_user, booking, "advance")
    Booking.objects.filter(pk=booking.pk).update(
        request_expires_at=timezone.now() - timedelta(minutes=1)
    )
    run_due_booking_timers()
    assert RefundRequest.objects.get(booking=booking).amount == booking.advance_paid


def test_step6_mechanic_cancel_refunds_everything(booking, customer, mechanic_user):
    advance = pay_upi(customer, mechanic_user, booking, "advance")
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    post(mechanic_user, f"bookings/{booking.id}/cancel/", {"reason": "Tools broken"})
    assert RefundRequest.objects.get(booking=booking).amount == advance.amount


def test_step6_customer_cancel_deducts_the_fee_first(
    booking, customer, mechanic_user, settings
):
    settings.BOOKING_CANCELLATION_FEE = 20  # bill = 24.60 with GST and platform fee
    advance = pay_upi(customer, mechanic_user, booking, "advance")
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    post(customer, f"bookings/{booking.id}/cancel/", {"reason": "Plans changed"})
    refund = RefundRequest.objects.get(booking=booking)
    assert refund.amount == advance.amount - Decimal("24.60")


def test_step6_no_refund_when_fee_uses_the_whole_advance(booking, customer, mechanic_user):
    pay_upi(customer, mechanic_user, booking, "advance")  # ₹60 against ₹121.77
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    post(customer, f"bookings/{booking.id}/cancel/", {"reason": "Plans changed"})
    assert not RefundRequest.objects.filter(booking=booking).exists()


def test_step6_advance_confirmed_after_reject_is_refunded(booking, customer, mechanic_user):
    payment = report_upi(customer, booking, "advance")
    post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    assert not RefundRequest.objects.exists()
    post(mechanic_user, "payments/upi/confirm/", {"payment_id": payment.id})
    assert RefundRequest.objects.get(booking=booking).amount == payment.amount


def test_step6_dead_booking_takes_no_new_payment(booking, customer, mechanic_user):
    post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    assert start_upi(customer, booking, "advance").status_code == 400


def test_step6_strangers_cannot_touch_the_refund(
    booking, customer, other_customer, mechanic_user, colleague_user
):
    pay_upi(customer, mechanic_user, booking, "advance")
    post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    refund = RefundRequest.objects.get(booking=booking)
    assert post(colleague_user, f"payments/refunds/{refund.id}/sent/").status_code == 404
    post(mechanic_user, f"payments/refunds/{refund.id}/sent/")
    assert post(other_customer, f"payments/refunds/{refund.id}/received/").status_code == 404
    assert post(customer, "payments/refunds/999999/received/").status_code == 404


def test_step6_admin_refund_closes_the_request(booking, customer, mechanic_user, admin_user):
    advance = pay_upi(customer, mechanic_user, booking, "advance")
    post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    assert post(admin_user, f"payments/{advance.id}/refund/").status_code == 200
    assert RefundRequest.objects.get(booking=booking).status == "admin_refunded"


def test_step6_one_razorpay_payment_cannot_be_counted_twice(booking, customer):
    order = post(
        customer, "payments/create-order/", {"booking_id": booking.id, "purpose": "advance"}
    ).data
    body = {
        "razorpay_order_id": order["order_id"],
        "razorpay_payment_id": "pay_1",
        "razorpay_signature": "x",
    }
    assert post(customer, "payments/verify/", body).status_code == 200
    booking.refresh_from_db()
    once = booking.advance_paid
    assert post(customer, "payments/verify/", body).status_code == 400
    booking.refresh_from_db()
    assert booking.advance_paid == once


def test_step6_booking_with_money_owed_cannot_be_deleted(booking, customer, mechanic_user):
    for user in (customer, mechanic_user):
        assert auth_client(user).delete(f"/api/v1/bookings/{booking.id}/").status_code == 405
    assert Booking.objects.filter(pk=booking.pk).exists()


# ---------------------------------------------------------------- step 7


def make_overdue(payment):
    Payment.objects.filter(pk=payment.pk).update(
        confirm_due_at=timezone.now() - timedelta(minutes=1)
    )


def test_step7_unconfirmed_payment_reaches_admin_and_is_confirmed(
    billed, customer, mechanic_user, admin_user
):
    payment = report_upi(customer, billed)
    assert payment.confirm_due_at > timezone.now()
    assert alert(mechanic_user, "payment_confirm_due")
    assert run_due_booking_timers()["disputes_opened"] == 0  # still in time

    make_overdue(payment)
    assert run_due_booking_timers()["disputes_opened"] == 1
    assert run_due_booking_timers()["disputes_opened"] == 0  # opened only once
    assert alert(admin_user, "dispute_opened").data["screen"] == "disputes"

    listed = auth_client(admin_user).get("/api/v1/payments/disputes/").data
    assert [row["booking_number"] for row in listed] == [billed.booking_number]
    decided = post(
        admin_user, f"payments/disputes/{listed[0]['id']}/decide/", {"decision": "confirm"}
    )
    assert decided.status_code == 200, decided.data
    billed.refresh_from_db()
    assert billed.paid_at and billed.status == Booking.Status.CLOSED  # visit closes once paid
    assert alert(customer, "dispute_confirmed") and alert(mechanic_user, "dispute_confirmed")


def test_step7_admin_reject_needs_reason_and_lets_customer_pay_again(
    billed, customer, mechanic_user, admin_user
):
    payment = report_upi(customer, billed)
    make_overdue(payment)
    run_due_booking_timers()
    path = f"payments/disputes/{PaymentDispute.objects.get().id}/decide/"
    assert post(admin_user, path, {"decision": "reject"}).status_code == 400
    rejected = post(admin_user, path, {"decision": "reject", "note": "Not in bank statement"})
    assert rejected.data["status"] == "rejected"
    billed.refresh_from_db()
    assert billed.status == Booking.Status.WAITING_APPROVAL
    assert post(admin_user, path, {"decision": "confirm"}).status_code == 400  # final
    pay_upi(customer, mechanic_user, billed)
    assert billed.status == Booking.Status.CLOSED


def test_step7_late_workshop_confirmation_closes_the_dispute(
    billed, customer, mechanic_user, admin_user
):
    payment = report_upi(customer, billed)
    make_overdue(payment)
    run_due_booking_timers()
    post(mechanic_user, "payments/upi/confirm/", {"payment_id": payment.id})
    dispute = PaymentDispute.objects.get()
    assert dispute.status == "confirmed"
    path = f"payments/disputes/{dispute.id}/decide/"
    assert post(admin_user, path, {"decision": "confirm"}).status_code == 400
    billed.refresh_from_db()
    assert billed.advance_paid == billed.total_amount  # counted once


def test_step7_only_admin_sees_and_decides(billed, customer, mechanic_user):
    payment = report_upi(customer, billed)
    make_overdue(payment)
    run_due_booking_timers()
    path = f"payments/disputes/{PaymentDispute.objects.get().id}/decide/"
    for user in (customer, mechanic_user):
        assert auth_client(user).get("/api/v1/payments/disputes/").status_code == 403
        assert post(user, path, {"decision": "confirm"}).status_code == 403


def test_step7_reporting_twice_does_not_restart_the_timer(billed, customer):
    payment = report_upi(customer, billed)
    again = post(customer, "payments/upi/report/", {"payment_id": payment.id})
    assert again.status_code == 400
    assert start_upi(customer, billed).status_code == 400


# ---------------------------------------------------------------- step 8


@pytest.fixture
def at_customer(pickup, mechanic_user):
    assert set_status(auth_client(mechanic_user), pickup.id, "on_the_way").status_code == 200
    return pickup


def test_step8_pickup_needs_photos_and_otp(at_customer, customer, mechanic_user):
    client, bid = auth_client(mechanic_user), at_customer.id
    assert set_status(client, bid, "vehicle_picked_up", handover=False).status_code == 400
    assert submit_handover(client, bid, photos=1).status_code == 400
    assert submit_handover(client, bid, odometer_km="").status_code == 400
    assert submit_handover(client, bid, fuel_level="lots").status_code == 400

    sent = submit_handover(client, bid)
    assert sent.status_code == 200, sent.data
    code = latest_handover_otp(bid)
    assert code not in str(sent.data)  # the runner must get it from the customer
    assert set_status(client, bid, "vehicle_picked_up", handover=False).status_code == 400

    done = client.post(f"/api/v1/bookings/{bid}/handover/verify/", {"otp": code}, format="json")
    assert done.status_code == 200, done.data
    record = done.data["handovers"][0]
    assert (record["leg"], record["odometer_km"], record["fuel_level"]) == ("pickup", 12500, "half")
    assert len(record["photo_ids"]) == 2
    moved = set_status(client, bid, "vehicle_picked_up", handover=False)
    assert moved.data["status"] == "vehicle_picked_up"


def test_step8_return_needs_its_own_handover(at_customer, customer, mechanic_user):
    client, bid = auth_client(mechanic_user), at_customer.id
    set_status(client, bid, "vehicle_picked_up")
    post(customer, f"bookings/{bid}/cancel/", {"reason": "Please return it"})
    set_status(client, bid, "return_on_the_way")
    assert set_status(client, bid, "return_delivered", handover=False).status_code == 400
    complete_handover(client, bid)
    assert set_status(client, bid, "return_delivered", handover=False).status_code == 200
    legs = HandoverRecord.objects.filter(booking=at_customer, verified_at__isnull=False)
    assert sorted(legs.values_list("leg", flat=True)) == ["pickup", "return"]


def test_step8_wrong_codes_lock_and_resend_recovers(at_customer, mechanic_user):
    client, bid = auth_client(mechanic_user), at_customer.id
    submit_handover(client, bid)
    good = latest_handover_otp(bid)
    bad = "000000" if good != "000000" else "111111"
    path = f"/api/v1/bookings/{bid}/handover/verify/"
    for _ in range(5):
        assert client.post(path, {"otp": bad}, format="json").status_code == 400
    assert client.post(path, {"otp": good}, format="json").status_code == 400  # locked

    resend = f"/api/v1/bookings/{bid}/handover/resend-otp/"
    assert client.post(resend).status_code == 400  # cooldown
    HandoverRecord.objects.update(otp_sent_at=timezone.now() - timedelta(minutes=1))
    assert client.post(resend).status_code == 200
    code = latest_handover_otp(bid)
    assert client.post(path, {"otp": code}, format="json").status_code == 200


def test_step8_expired_code_fails(at_customer, mechanic_user):
    client, bid = auth_client(mechanic_user), at_customer.id
    submit_handover(client, bid)
    HandoverRecord.objects.update(otp_expires_at=timezone.now() - timedelta(seconds=1))
    body = {"otp": latest_handover_otp(bid)}
    path = f"/api/v1/bookings/{bid}/handover/verify/"
    assert client.post(path, body, format="json").status_code == 400


def test_step8_only_the_active_runner_can_do_it(
    pickup, customer, mechanic_user, colleague_user
):
    owner, colleague = auth_client(mechanic_user), auth_client(colleague_user)
    member = MechanicWorkshopMember.objects.get(member_user=colleague_user)
    body = {"leg": "pickup_inbound", "member_id": member.id}
    owner.post(f"/api/v1/bookings/{pickup.id}/assign-leg/", body, format="json")
    colleague.post(f"/api/v1/bookings/{pickup.id}/respond-leg/", {"action": "accept"}, format="json")
    set_status(colleague, pickup.id, "on_the_way")
    assert submit_handover(owner, pickup.id).status_code == 403
    assert submit_handover(auth_client(customer), pickup.id).status_code == 403
    assert set_status(colleague, pickup.id, "vehicle_picked_up").status_code == 200


def test_step8_corrected_submission_replaces_the_photos(at_customer, mechanic_user):
    client = auth_client(mechanic_user)
    submit_handover(client, at_customer.id)
    fixed = submit_handover(client, at_customer.id, odometer_km=12600)
    assert fixed.data["handovers"][0]["odometer_km"] == 12600
    assert len(fixed.data["handovers"][0]["photo_ids"]) == 2
    assert BookingMedia.active.filter(booking=at_customer).count() == 2


# ---------------------------------------------------------------- step 9


def test_step9_every_alert_names_the_screen_to_act_on(
    billed, customer, mechanic_user, admin_user
):
    """Runs a raise, a dispute and a late refund, then checks where each alert leads."""
    post(mechanic_user, f"bookings/{billed.id}/adjust-bill/", {"items": [labour(1500)]})
    post(customer, f"bookings/{billed.id}/approve-bill/")
    make_overdue(report_upi(customer, billed))
    run_due_booking_timers()
    expected = {
        (customer.id, "bill_changed"): "billing",
        (mechanic_user.id, "bill_change_accepted"): "billing",
        (mechanic_user.id, "payment_confirm_due"): "billing",
        (admin_user.id, "dispute_opened"): "disputes",
    }
    for (user_id, event), screen in expected.items():
        note = Notification.objects.filter(user_id=user_id, data__event=event).first()
        assert note
        assert note.data["screen"] == screen
        assert note.data["booking_id"] == billed.id


def test_step9_handover_otp_goes_only_to_the_customer(at_customer, customer, mechanic_user):
    submit_handover(auth_client(mechanic_user), at_customer.id)
    notes = Notification.objects.filter(data__event="handover_otp")
    assert [n.user_id for n in notes] == [customer.id]


# ---------------------------------------------------------------- gaps found in the second review


def test_step5_removed_bill_lines_do_not_come_back(billed, customer, mechanic_user):
    """The editor saves the lines it was given, so an old line would be charged again."""
    path = f"bookings/{billed.id}/adjust-bill/"
    raised = post(mechanic_user, path, {"items": [labour(1500)]}).data
    assert [i["unit_price"] for i in raised["estimate_items"]] == ["1500.00"]
    post(customer, f"bookings/{billed.id}/approve-bill/")
    seen = auth_client(mechanic_user).get(f"/api/v1/bookings/{billed.id}/").data["estimate_items"]
    lines = [
        {k: item[k] for k in ("item_type", "description", "quantity")} | {"unit_price": "1200"}
        for item in seen
    ]
    assert post(mechanic_user, path, {"items": lines}).data["total_amount"] == "1476.00"


@pytest.mark.parametrize("winner", ["cancelled", "timed_out", "rejected"])
def test_step1_accept_loses_if_the_request_just_ended(booking, mechanic_user, winner):
    from apps.bookings.services import BookingService

    stale = Booking.objects.get(pk=booking.pk)
    Booking.objects.filter(pk=booking.pk).update(status=winner)
    with pytest.raises(ValueError, match="just updated"):
        BookingService.transition(stale, "accepted", mechanic_user)
    booking.refresh_from_db()
    assert booking.status == winner


def reject_with_advance(booking, customer, mechanic_user):
    advance = pay_upi(customer, mechanic_user, booking, "advance")
    post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    return advance, RefundRequest.objects.get(booking=booking)


def razorpay_advance(booking, customer, mechanic_user):
    order = post(
        customer, "payments/create-order/", {"booking_id": booking.id, "purpose": "advance"}
    ).data
    post(
        customer,
        "payments/verify/",
        {
            "razorpay_order_id": order["order_id"],
            "razorpay_payment_id": "pay_1",
            "razorpay_signature": "x",
        },
    )
    post(mechanic_user, f"bookings/{booking.id}/reject/", {"reason": "No time today"})
    # Same as a real order, not one made without Razorpay keys.
    Payment.objects.filter(booking=booking).update(razorpay_order_id="order_real")
    return Payment.objects.get(booking=booking), RefundRequest.objects.get(booking=booking)


def test_step6_ignored_refund_reaches_the_admin_once(booking, customer, mechanic_user, admin_user):
    _, refund = reject_with_advance(booking, customer, mechanic_user)
    assert run_due_booking_timers()["refunds_escalated"] == 0
    RefundRequest.objects.update(created_at=timezone.now() - timedelta(hours=25))
    assert run_due_booking_timers()["refunds_escalated"] == 1
    assert run_due_booking_timers()["refunds_escalated"] == 0
    assert alert(admin_user, "refund_overdue").data["screen"] == "disputes"
    assert alert(mechanic_user, "refund_overdue").data["screen"] == "booking"


def test_step6_unconfirmed_refund_reminds_the_customer(booking, customer, mechanic_user, admin_user):
    _, refund = reject_with_advance(booking, customer, mechanic_user)
    post(mechanic_user, f"payments/refunds/{refund.id}/sent/")
    RefundRequest.objects.update(sent_at=timezone.now() - timedelta(hours=25))
    assert run_due_booking_timers()["refunds_escalated"] == 1
    assert alert(customer, "refund_overdue")
    assert not alert(admin_user, "refund_overdue")


def test_step6_customer_can_say_the_refund_never_came(
    booking, customer, other_customer, mechanic_user, admin_user
):
    _, refund = reject_with_advance(booking, customer, mechanic_user)
    path = f"payments/refunds/{refund.id}/not-received/"
    assert post(customer, path).status_code == 400  # nothing was sent yet
    post(mechanic_user, f"payments/refunds/{refund.id}/sent/", {"reference": "UTR1"})
    assert post(other_customer, path).status_code == 404
    assert post(customer, path).data["status"] == "due"
    assert "UTR1" in alert(admin_user, "refund_missing").body
    assert alert(mechanic_user, "refund_missing")
    assert post(mechanic_user, f"payments/refunds/{refund.id}/sent/").data["status"] == "sent"


def test_step6_admin_pays_when_the_workshop_does_not(
    booking, customer, mechanic_user, admin_user, monkeypatch
):
    advance, refund = reject_with_advance(booking, customer, mechanic_user)
    # Even with live keys, UPI money must never be sent to Razorpay.
    monkeypatch.setattr("apps.payments.services.get_razorpay_client", lambda: object())
    path = f"payments/refunds/{refund.id}/admin/"
    assert post(mechanic_user, path, {"reference": "UTR7"}).status_code == 403
    assert post(admin_user, path).status_code == 400  # reference needed
    done = post(admin_user, path, {"reference": "UTR7"})
    assert (done.data["status"], done.data["reference"]) == ("admin_refunded", "UTR7")
    advance.refresh_from_db()
    assert (advance.status, advance.refund_amount) == ("refunded", advance.amount)
    assert alert(customer, "refund_issued") and alert(mechanic_user, "refund_issued")
    assert post(admin_user, path, {"reference": "UTR7"}).status_code == 400
    assert post(mechanic_user, f"payments/refunds/{refund.id}/sent/").status_code == 400


class FakeRazorpay:
    def __init__(self, fail=False):
        self.calls, self.fail, self.payment = [], fail, self

    def refund(self, payment_id, body):
        if self.fail:
            raise RuntimeError("gateway down")
        self.calls.append((payment_id, body["amount"]))
        return {"id": "rfnd_9"}


def test_step6_razorpay_refund_goes_through_the_gateway(
    booking, customer, mechanic_user, admin_user, monkeypatch
):
    payment, refund = razorpay_advance(booking, customer, mechanic_user)
    assert refund.payer == "platform"
    gateway = FakeRazorpay()
    monkeypatch.setattr("apps.payments.services.get_razorpay_client", lambda: gateway)
    path = f"payments/refunds/{refund.id}/admin/"
    assert post(admin_user, path).data["status"] == "admin_refunded"
    assert post(admin_user, path).status_code == 400
    assert gateway.calls == [("pay_1", int(payment.amount * 100))]


def test_step6_failed_gateway_refund_stays_open(
    booking, customer, mechanic_user, admin_user, monkeypatch
):
    payment, refund = razorpay_advance(booking, customer, mechanic_user)
    monkeypatch.setattr("apps.payments.services.get_razorpay_client", lambda: FakeRazorpay(fail=True))
    failed = post(admin_user, f"payments/refunds/{refund.id}/admin/")
    assert failed.status_code == 400 and "dashboard" in failed.data["detail"]
    payment.refresh_from_db()
    refund.refresh_from_db()
    assert (payment.status, payment.refund_amount, refund.status) == ("captured", 0, "due")


def test_step6_admin_cannot_refund_more_than_was_paid(booking, customer, mechanic_user, admin_user):
    advance, _ = reject_with_advance(booking, customer, mechanic_user)
    path = f"payments/{advance.id}/refund/"
    for amount in ("99999", "0", "-5", "abc"):
        assert post(admin_user, path, {"amount": amount}).status_code == 400
    assert post(admin_user, path, {"amount": "20"}).status_code == 200
    assert post(admin_user, path, {"amount": str(advance.amount)}).status_code == 400
    assert post(admin_user, path).status_code == 200
    advance.refresh_from_db()
    assert (advance.status, advance.refund_amount) == ("refunded", advance.amount)
    assert post(admin_user, "payments/999999/refund/").status_code == 404
