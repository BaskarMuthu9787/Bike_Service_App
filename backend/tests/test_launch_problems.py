"""Six problems found by using the running app in Chrome."""

from datetime import timedelta
from decimal import Decimal
from importlib import import_module

import pytest
from django.apps import apps as django_apps
from django.utils import timezone

from apps.bookings.models import Booking, BookingLegAssignment
from apps.mechanics.models import MechanicProfile, MechanicWorkshopMember
from apps.notifications.models import Notification
from conftest import (
    accept_pickup_booking,
    approve_repairs_and_finish,
    auth_client,
    create_pickup_booking,
    pay_pickup_job,
    set_status,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def accepted(api_client, customer, bike, mechanic, mechanic_user, mock_road_route):
    return accept_pickup_booking(
        mechanic_user, create_pickup_booking(api_client, customer, bike, mechanic)
    )


@pytest.fixture
def assigned(accepted, mechanic_user, colleague_user):
    member = MechanicWorkshopMember.objects.get(member_user=colleague_user)
    auth_client(mechanic_user).post(
        f"/api/v1/bookings/{accepted.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": member.id},
        format="json",
    )
    return accepted


def cancel(user, booking):
    res = auth_client(user).post(
        f"/api/v1/bookings/{booking.id}/cancel/", {"reason": "Plans changed"}, format="json"
    )
    assert res.status_code == 200, res.data
    booking.refresh_from_db()
    return booking


def quote(user, booking):
    return auth_client(user).get(f"/api/v1/bookings/{booking.id}/cancel-quote/").data


def upi(customer, booking, purpose):
    return auth_client(customer).post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": purpose, "channel": "gpay"},
        format="json",
    )


def pay(customer, mechanic_user, booking, purpose):
    started = upi(customer, booking, purpose)
    assert started.status_code == 201, started.data
    body = {"payment_id": started.data["payment"]["id"]}
    assert auth_client(customer).post("/api/v1/payments/upi/report/", body).status_code == 200
    assert auth_client(mechanic_user).post("/api/v1/payments/upi/confirm/", body).status_code == 200
    booking.refresh_from_db()


# ---- 1. customer's phone after the job


def test_unanswered_run_closes_when_the_owner_does_the_pickup(
    assigned, mechanic_user, colleague_user
):
    for status in ("on_the_way", "vehicle_picked_up", "on_the_way_to_workshop", "in_service"):
        assert set_status(auth_client(mechanic_user), assigned.id, status).status_code == 200
    assert assigned.leg_assignments.get().status == "cancelled"
    late = auth_client(colleague_user).post(
        f"/api/v1/bookings/{assigned.id}/respond-leg/", {"action": "accept"}, format="json"
    )
    assert late.status_code in (400, 403, 404)


def test_old_open_run_on_a_closed_booking_hides_the_phone(assigned, customer, colleague_user):
    BookingLegAssignment.objects.update(status="active")
    path = f"/api/v1/bookings/{assigned.id}/"
    assert customer.phone in str(auth_client(colleague_user).get(path).data["customer_contact"])
    Booking.objects.filter(pk=assigned.pk).update(status="closed")
    assert customer.phone not in str(auth_client(colleague_user).get(path).data)
    import_module("apps.bookings.migrations.0018_close_finished_runs").close_finished_runs(
        django_apps, None
    )
    assert auth_client(colleague_user).get(path).status_code == 404


# ---- 2 and 3. cancelling


def test_quote_is_what_cancelling_costs_before_pickup(accepted, customer):
    shown = quote(customer, accepted)
    assert (shown["cancellation_fee"], shown["other_charges"], shown["total"]) == (
        "99.00",
        "0.00",
        "99.00",
    )
    assert cancel(customer, accepted).total_amount == Decimal(shown["total"])
    assert accepted.pickup_fee == 0


def test_quote_is_what_cancelling_costs_after_pickup(accepted, customer, mechanic_user):
    for status in ("on_the_way", "vehicle_picked_up"):
        set_status(auth_client(mechanic_user), accepted.id, status)
    shown = quote(customer, accepted)
    assert Decimal(shown["other_charges"]) > 0  # pickup done and return still to do
    assert cancel(customer, accepted).total_amount == Decimal(shown["total"])


def test_quote_includes_finished_work(booking, customer, mechanic_user):
    from conftest import advance_workshop_visit_to_in_service

    advance_workshop_visit_to_in_service(mechanic_user, booking)
    approve_repairs_and_finish(mechanic_user, customer, booking)
    shown = quote(customer, booking)
    assert cancel(customer, booking).total_amount == Decimal(shown["total"])


def test_cancelling_a_request_is_free(api_client, customer, bike, mechanic, mock_road_route):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    assert quote(customer, booking)["total"] == "0.00"
    assert cancel(customer, booking).total_amount == 0


def test_customer_owes_nothing_when_the_workshop_cancels(accepted, mechanic_user):
    assert quote(mechanic_user, accepted)["total"] == "0.00"
    assert cancel(mechanic_user, accepted).total_amount == 0


def test_cancellation_fee_can_be_paid_once(accepted, customer, mechanic_user):
    cancel(customer, accepted)
    pay(customer, mechanic_user, accepted, "final")
    assert (accepted.status, accepted.advance_paid, accepted.amount_due) == ("cancelled", 99, 0)
    assert not accepted.refund_requests.exists()
    assert upi(customer, accepted, "final").status_code == 400


def test_part_advance_leaves_the_rest_of_the_fee(accepted, customer, mechanic_user):
    pay(customer, mechanic_user, accepted, "advance")
    shown = quote(customer, accepted)
    cancel(customer, accepted)
    assert accepted.amount_due == Decimal(shown["amount_due"]) == 99 - accepted.advance_paid


def test_migration_corrects_old_unpaid_cancellations(accepted, customer):
    cancel(customer, accepted)
    Booking.objects.filter(pk=accepted.pk).update(pickup_fee=7, gst_amount=20, total_amount=130)
    import_module(
        "apps.bookings.migrations.0018_close_finished_runs"
    ).correct_unpaid_cancellations(django_apps, None)
    accepted.refresh_from_db()
    assert (accepted.total_amount, accepted.pickup_fee) == (99, 0)


# ---- 4. advance after accept


def test_advance_can_be_paid_after_accept_but_only_once(accepted, customer, mechanic_user):
    pay(customer, mechanic_user, accepted, "advance")
    assert accepted.advance_paid > 0 and accepted.status == "accepted"
    assert upi(customer, accepted, "advance").status_code == 400


def test_no_advance_once_the_bill_takes_over(booking, customer, mechanic_user):
    Booking.objects.filter(pk=booking.pk).update(status="waiting_approval")
    assert upi(customer, booking, "advance").status_code == 400


# ---- 5. online


def nearby(customer, lat="13.006", lng="80.257"):
    return auth_client(customer).get(f"/api/v1/mechanics/nearby/?lat={lat}&lng={lng}").data


def test_silent_mechanic_is_not_offered_until_the_app_opens(customer, bike, mechanic, api_client):
    from conftest import booking_payload

    MechanicProfile.objects.update(last_seen_at=timezone.now() - timedelta(minutes=31))
    assert nearby(customer) == []
    refused = auth_client(customer).post(
        "/api/v1/bookings/", booking_payload(bike, preferred_mechanic=mechanic.id), format="json"
    )
    assert refused.status_code == 400
    beat = auth_client(mechanic.user).post("/api/v1/mechanics/heartbeat/")
    assert beat.status_code == 204
    assert len(nearby(customer)) == 1


def test_old_gps_falls_back_to_the_workshop(customer, mechanic):
    far = {"current_latitude": "12.900000", "current_longitude": "80.100000"}
    MechanicProfile.objects.update(
        **far, location_updated_at=timezone.now() - timedelta(days=25)
    )
    row = nearby(customer)[0]
    assert row["distance_km"] == 0 and float(row["current_latitude"]) == 13.006
    MechanicProfile.objects.update(location_updated_at=timezone.now())
    assert nearby(customer) == []


# ---- colleague pay


def test_colleague_sees_the_pay_before_accepting(assigned, customer, colleague_user):
    path = f"/api/v1/bookings/{assigned.id}/"
    leg = auth_client(colleague_user).get(path).data["leg_assignments"][0]
    assert (leg["status"], leg["expected_payout"]) == ("pending", "50.00")
    runs = auth_client(colleague_user).get("/api/v1/mechanics/workshop/my-legs/").data
    assert runs[0]["expected_payout"] == "50.00"
    assert "₹50.00" in Notification.objects.filter(user=colleague_user).first().body
    assert auth_client(customer).get(path).data["leg_assignments"][0]["expected_payout"] is None


def test_return_run_still_open_after_payment(accepted, customer, mechanic_user, colleague_user):
    pay_pickup_job(accepted, customer, mechanic_user)
    member = MechanicWorkshopMember.objects.get(member_user=colleague_user)
    mech = auth_client(mechanic_user)
    mech.post(
        f"/api/v1/bookings/{accepted.id}/assign-leg/",
        {"leg": "return_outbound", "member_id": member.id},
        format="json",
    )
    auth_client(colleague_user).post(
        f"/api/v1/bookings/{accepted.id}/respond-leg/", {"action": "accept"}, format="json"
    )
    assert customer.phone in str(
        auth_client(colleague_user).get(f"/api/v1/bookings/{accepted.id}/").data["customer_contact"]
    )


# ---- minimum trip fee and colleagues


@pytest.mark.parametrize("km, fee", [(0.5, "50.00"), (12.5, "50.00"), (20, "80.00")])
def test_a_trip_costs_at_least_the_minimum(km, fee):
    from apps.bookings.logistics import fee_from_km

    assert fee_from_km(km) == Decimal(fee)


def test_minimum_covers_the_colleague_and_collecting_it_yourself_is_free(
    assigned, customer, mechanic_user
):
    leg = assigned.leg_assignments.get()
    from apps.bookings.leg_assignments import expected_payout

    assert assigned.pickup_fee == expected_payout(leg) == 50
    client = auth_client(customer)
    Booking.objects.filter(pk=assigned.pk).update(status="waiting_approval")
    for mode, fee in (("return_to_pickup", 50), ("workshop_pickup", 0)):
        res = client.post(
            f"/api/v1/bookings/{assigned.id}/return-preference/", {"drop_mode": mode}, format="json"
        )
        assert Decimal(res.data["drop_fee"]) == fee


def test_customers_cannot_find_or_book_a_colleague(customer, bike, mechanic, colleague_user):
    from conftest import booking_payload

    colleague = colleague_user.mechanic_profile
    MechanicProfile.objects.filter(pk=colleague.pk).update(
        is_online=True, last_seen_at=timezone.now(), base_latitude="13.006", base_longitude="80.257"
    )
    assert [m["id"] for m in nearby(customer)] == [mechanic.id]
    refused = auth_client(customer).post(
        "/api/v1/bookings/", booking_payload(bike, preferred_mechanic=colleague.id), format="json"
    )
    assert refused.status_code == 400
    MechanicWorkshopMember.objects.update(is_active=False)
    assert len(nearby(customer)) == 2  # left the workshop: works alone again


def test_live_update_is_sent_only_after_the_change_is_saved(
    accepted, mechanic_user, django_capture_on_commit_callbacks, monkeypatch
):
    from apps.bookings import services

    sent = []

    class Layer:
        async def group_send(self, group, message):
            sent.append(message["data"]["status"])

    monkeypatch.setattr(services, "get_channel_layer", lambda: Layer())
    with django_capture_on_commit_callbacks(execute=False) as waiting:
        set_status(auth_client(mechanic_user), accepted.id, "on_the_way")
        assert sent == []
    for callback in waiting:
        callback()
    assert sent == ["on_the_way"]
