"""Cancelling a car job: free until the repairs are approved, then parts, finished work and trips."""

from decimal import Decimal

import pytest

from apps.bookings.models import Booking, CarPart
from apps.notifications.models import Notification
from apps.payments.models import RefundRequest
from conftest import auth_client, set_status
from test_car_service import add_part, add_quote, approve, book, job, parts, picked_up, send_list  # noqa: F401
from test_workflow_steps import pay_upi, post

pytestmark = pytest.mark.django_db


def quote(customer, booking):
    return auth_client(customer).get(f"/api/v1/bookings/{booking.id}/cancel-quote/").data


def cancel(user, booking, **extra):
    return post(user, f"bookings/{booking.id}/cancel/", {"reason": "I changed my mind", **extra})


@pytest.fixture
def ordered(job, customer, mechanic_user):  # noqa: F811
    part = add_part(mechanic_user, job)
    add_quote(mechanic_user, job, part, 1180)
    approve(customer, job, send_list(mechanic_user, job, part))
    assert post(mechanic_user, f"{parts(job)}{part}/order/").status_code == 200
    job.refresh_from_db()
    return part


def test_free_until_the_repairs_are_approved(job, customer, mechanic_user):  # noqa: F811
    part = add_part(mechanic_user, job)
    add_quote(mechanic_user, job, part, 1180)
    sent = send_list(mechanic_user, job, part)
    assert (quote(customer, job)["total"], quote(customer, job)["lines"]) == ("0.00", [])
    approve(customer, job, sent)
    # Approved, but nothing is ordered or done yet.
    assert quote(customer, job)["total"] == "0.00"
    post(mechanic_user, f"{parts(job)}{part}/order/")
    # ₹1,180 with GST, and no labour because the repair has not been done.
    assert quote(customer, job)["total"] == "1180.00"


def test_ordered_part_is_billed_and_still_comes(job, ordered, customer, mechanic_user):  # noqa: F811
    assert [(x["label"], x["amount"]) for x in quote(customer, job)["lines"]] == [
        ("Front strut (genuine)", "1000.00"), ("GST", "180.00"),
    ]
    assert cancel(customer, job).status_code == 200
    job.refresh_from_db()
    assert (job.total_amount, job.cancellation_fee) == (Decimal("1180.00"), 0)
    assert CarPart.objects.get(pk=ordered).status == "ordered"
    assert "Front strut" in Notification.objects.get(user=mechanic_user, data__event="parts_to_hand_over").body
    assert not Notification.objects.filter(data__event="parts_to_cancel").exists()

    assert post(mechanic_user, f"{parts(job)}{ordered}/arrived/").status_code == 200
    assert "ask the garage for it" in Notification.objects.filter(
        user=customer, data__event="part_arrived").latest("id").body
    assert post(mechanic_user, f"bookings/{job.id}/complete-cancel-return/").data["status"] == "cancelled"
    job.refresh_from_db()
    assert job.total_amount == Decimal("1180.00")
    assert pay_upi(customer, mechanic_user, job, "final").amount == Decimal("1180.00")
    job.refresh_from_db()
    assert job.status == "cancelled" and job.amount_due == 0
    again = post(customer, "payments/upi/init/", {"booking_id": job.id, "purpose": "final", "channel": "gpay"})
    assert again.status_code == 400


def test_garage_cannot_bill_again_after_the_customer_cancelled(job, ordered, customer, mechanic_user):  # noqa: F811
    cancel(customer, job)
    post(mechanic_user, f"bookings/{job.id}/status/", {"status": "repair_finished"})
    post(mechanic_user, f"bookings/{job.id}/estimate/",
         {"items": [{"item_type": "labour", "description": "More", "quantity": 1, "unit_price": "9000"}]})
    job.refresh_from_db()
    assert job.total_amount == Decimal("1180.00")


def test_finished_work_is_billed_with_or_without_a_bill(job, ordered, customer, mechanic_user):  # noqa: F811
    post(mechanic_user, f"{parts(job)}{ordered}/arrived/")
    assert set_status(auth_client(mechanic_user), job.id, "repair_finished").status_code == 200
    assert quote(customer, job)["total"] == "1888.00"  # (1000 + 600 labour) + 18%
    # A higher bill that the customer never accepted does not count.
    bill = [{"item_type": "labour", "description": "Labour", "quantity": 1, "unit_price": "5000"}]
    sent = post(mechanic_user, f"bookings/{job.id}/estimate/", {"items": bill})
    assert sent.data["bill_change_pending"] is True
    assert quote(customer, job)["total"] == "1888.00"
    assert cancel(customer, job).status_code == 200
    job.refresh_from_db()
    assert job.total_amount == Decimal("1888.00")


def test_inspection_bill_stays_when_everything_was_left_for_later(job, customer, mechanic_user):  # noqa: F811
    sent = send_list(mechanic_user, job)
    post(customer, f"bookings/{job.id}/decide-repairs/",
         {"decisions": [{"id": sent.data["repair_options"][0]["id"], "decision": "defer"}]})
    assert quote(customer, job)["total"] == "116.82"


def test_advance_pays_first_and_the_rest_goes_back(job, customer, mechanic_user):  # noqa: F811
    pay_upi(customer, mechanic_user, job, "advance")
    part = add_part(mechanic_user, job)
    add_quote(mechanic_user, job, part, 590)
    approve(customer, job, send_list(mechanic_user, job, part))
    post(mechanic_user, f"{parts(job)}{part}/order/")
    seen = quote(customer, job)
    assert (seen["total"], seen["amount_due"], seen["refund"]) == ("590.00", "0.00", "410.00")
    cancel(customer, job)
    post(mechanic_user, f"bookings/{job.id}/complete-cancel-return/")
    assert RefundRequest.objects.get(booking=job).amount == Decimal("410.00")


def test_garage_or_admin_cancelling_costs_the_customer_nothing(job, ordered, customer, mechanic_user):  # noqa: F811
    assert cancel(mechanic_user, job).status_code == 200
    job.refresh_from_db()
    assert job.total_amount == 0
    assert CarPart.objects.get(pk=ordered).status == "cancelled"


def test_part_the_owner_collects_is_not_on_the_garage_bill(job, customer, mechanic_user):  # noqa: F811
    part = add_part(mechanic_user, job)
    add_quote(mechanic_user, job, part, 1180)
    post(mechanic_user, f"{parts(job)}{part}/collect-by/", {"collect_by": "customer"})
    approve(customer, job, send_list(mechanic_user, job, part))
    post(mechanic_user, f"{parts(job)}{part}/order/")
    assert quote(customer, job)["total"] == "0.00"
    cancel(customer, job)
    job.refresh_from_db()
    assert job.total_amount == 0 and CarPart.objects.get(pk=part).status == "cancelled"


def test_new_list_does_not_make_an_ordered_part_free(job, ordered, customer, mechanic_user):  # noqa: F811
    assert send_list(mechanic_user, job, ordered).status_code == 200
    assert quote(customer, job)["total"] == "1180.00"
    cancel(customer, job)
    job.refresh_from_db()
    assert job.total_amount == Decimal("1180.00")


def test_pickup_trips_are_charged_only_after_approval(customer, car, mechanic, mechanic_user, mock_road_route):
    booking = picked_up(customer, car, mechanic, mechanic_user)
    owner = auth_client(mechanic_user)
    for step in ("on_the_way_to_workshop", "in_service"):
        assert set_status(owner, booking.id, step).status_code == 200
    sent = send_list(mechanic_user, booking)
    assert quote(customer, booking)["total"] == "0.00"
    approve(customer, booking, sent)
    seen = quote(customer, booking)
    assert [x["label"] for x in seen["lines"]] == ["Pickup and return trips", "GST"]
    assert cancel(customer, booking, agreed_total=seen["total"]).status_code == 200
    booking.refresh_from_db()
    assert booking.status == "return_from_workshop"
    trips = booking.pickup_fee + booking.drop_fee
    assert trips >= 100 and booking.total_amount == Decimal(seen["total"]) == trips * Decimal("1.18")


def test_cost_that_changed_has_to_be_confirmed_again(job, ordered, customer):  # noqa: F811
    refused = cancel(customer, job, agreed_total="0.00")
    assert refused.status_code == 400 and "1180.00" in refused.data["detail"]
    job.refresh_from_db()
    assert job.status == "in_service" and not job.cancelled_by_id
    assert cancel(customer, job, agreed_total="1180.00").status_code == 200


@pytest.mark.parametrize("path, extra", [("payments/upi/init/", {"channel": "gpay"}), ("payments/create-order/", {})])
def test_nothing_due_means_no_new_payment(path, extra, customer, car, mechanic, mechanic_user, settings):
    settings.ALLOW_TEST_PAYMENTS = True
    booking = book(customer, car, mechanic)
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    Booking.objects.filter(pk=booking.pk).update(status="closed", total_amount=0)
    refused = post(customer, path, {"booking_id": booking.id, "purpose": "final", **extra})
    assert refused.status_code == 400 and "nothing to pay" in str(refused.data).lower()
    assert not booking.payments.exists()
