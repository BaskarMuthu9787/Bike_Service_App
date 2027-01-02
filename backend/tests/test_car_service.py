"""Car service: its own prices, garage registration, and parts bought from showrooms by phone."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.bookings.models import Booking, CarPart
from apps.mechanics.models import MechanicProfile
from apps.mechanics.services import MechanicService
from apps.notifications.models import Notification
from apps.payments.models import RefundRequest
from conftest import (
    advance_workshop_visit_to_in_service,
    auth_client,
    booking_payload,
    set_status,
)
from test_workflow_steps import pay_upi, post

pytestmark = pytest.mark.django_db


def book(customer, car, mechanic, mode="workshop_visit"):
    payload = booking_payload(car, service_mode=mode, preferred_mechanic=mechanic.id)
    payload.pop("bike")
    payload |= {"vertical": "car", "car": car.id, "service_type": "periodic_service"}
    made = post(customer, "bookings/", payload)
    assert made.status_code == 201, made.data
    return Booking.objects.get(pk=made.data["id"])


@pytest.fixture
def job(customer, car, mechanic, mechanic_user):
    booking = book(customer, car, mechanic)
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    booking.refresh_from_db()
    return booking


# ------------------------------------------------------------------ prices


def test_car_trip_costs_10_per_km_and_bike_stays_at_4(customer, car, bike, mechanic, mock_road_route):
    def preview(vertical):
        return auth_client(customer).get(
            "/api/v1/bookings/price-preview/",
            {"mechanic_id": mechanic.id, "lat": 13.0, "lng": 80.2, "vertical": vertical},
        ).data

    seen_car, seen_bike = preview("car"), preview("bike")
    km = Decimal(seen_car["pickup_distance_km"])
    assert Decimal(seen_car["pickup_fee"]) == max(km * 10, Decimal(50))
    assert Decimal(seen_bike["pickup_fee"]) == max(km * 4, Decimal(50))
    assert (seen_car["advance_amount"], seen_car["cancellation_fee"]) == ("1000.00", "0.00")
    assert seen_bike["cancellation_fee"] == "99.00"
    booking = book(customer, car, mechanic, "pickup")
    assert booking.pickup_fee == max(booking.pickup_distance_km * 10, Decimal(50))


def picked_up(customer, car, mechanic, mechanic_user):
    booking = book(customer, car, mechanic, "pickup")
    owner = auth_client(mechanic_user)
    assert post(mechanic_user, f"bookings/{booking.id}/accept/").status_code == 200
    set_status(owner, booking.id, "on_the_way")
    assert set_status(owner, booking.id, "vehicle_picked_up").status_code == 200
    booking.refresh_from_db()
    return booking


def test_cancelling_a_car_is_free_even_after_pickup(customer, car, mechanic, mechanic_user, mock_road_route):
    booking = picked_up(customer, car, mechanic, mechanic_user)
    quote = auth_client(customer).get(f"/api/v1/bookings/{booking.id}/cancel-quote/").data
    assert quote["total"] == "0.00"
    assert post(customer, f"bookings/{booking.id}/cancel/", {"reason": "Changed my mind"}).status_code == 200
    booking.refresh_from_db()
    assert booking.total_amount == 0 and booking.cancellation_return_pending


def test_the_planned_500_fee_works_when_switched_on(
    customer, car, mechanic, mechanic_user, settings
):
    settings.CAR_CANCELLATION_FEE = 500
    booking = book(customer, car, mechanic)
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    post(customer, f"bookings/{booking.id}/cancel/", {"reason": "Changed my mind"})
    booking.refresh_from_db()
    assert booking.cancellation_fee == booking.total_amount == Decimal("500.00")


def test_cancel_returns_the_whole_advance(customer, car, mechanic, mechanic_user):
    booking = book(customer, car, mechanic)
    post(mechanic_user, f"bookings/{booking.id}/accept/")
    assert pay_upi(customer, mechanic_user, booking, "advance").amount == Decimal("1000.00")
    post(customer, f"bookings/{booking.id}/cancel/", {"reason": "Changed my mind"})
    assert RefundRequest.objects.get(booking=booking).amount == Decimal("1000.00")


def test_advance_above_the_bill_is_sent_back(job, customer, mechanic_user):
    pay_upi(customer, mechanic_user, job, "advance")
    sent = post(mechanic_user, f"bookings/{job.id}/repair-proposal/", {"items": [
        {"work_type": "ac_repair", "labour_amount": "500", "parts_amount": "0"}]})
    option = sent.data["repair_options"][0]["id"]
    post(customer, f"bookings/{job.id}/decide-repairs/", {"decisions": [{"id": option, "decision": "defer"}]})
    job.refresh_from_db()
    assert job.total_amount == Decimal("116.82") and job.amount_due == 0  # inspection 99 + GST
    assert post(mechanic_user, f"bookings/{job.id}/settle/").status_code == 403
    done = post(customer, f"bookings/{job.id}/settle/")
    assert done.status_code == 200, done.data
    assert done.data["status"] == "closed"
    refund = RefundRequest.objects.get(booking=job)
    assert refund.amount == Decimal("883.18")
    job.refresh_from_db()
    assert job.workshop_earned == Decimal("116.82")
    assert post(customer, f"bookings/{job.id}/settle/").status_code == 400
    post(mechanic_user, f"payments/refunds/{refund.id}/sent/", {"reference": "UPI1"})
    post(customer, f"payments/refunds/{refund.id}/received/")
    job.refresh_from_db()
    assert job.workshop_earned == Decimal("116.82")


def test_bill_above_the_advance_cannot_be_settled_free(job, customer, mechanic_user):
    sent = post(mechanic_user, f"bookings/{job.id}/repair-proposal/", {"items": [
        {"work_type": "ac_repair", "labour_amount": "500", "parts_amount": "0"}]})
    post(customer, f"bookings/{job.id}/decide-repairs/",
         {"decisions": [{"id": sent.data["repair_options"][0]["id"], "decision": "defer"}]})
    assert post(customer, f"bookings/{job.id}/settle/").status_code == 400


# ------------------------------------------------------------------ 25 km


def test_car_search_reaches_25_km_and_bike_stays_at_10(mechanic, customer):
    mechanic.is_online, mechanic.last_seen_at = True, timezone.now()
    mechanic.save()
    lat, lng = mechanic.position

    def found(km, vertical):
        # one degree north is about 111 km
        return len(auth_client(customer).get(
            "/api/v1/mechanics/nearby/", {"lat": float(lat) + km / 111.2, "lng": lng, "vertical": vertical}).data)

    assert [found(20, "car"), found(27, "car")] == [1, 0]
    assert [found(8, "bike"), found(20, "bike")] == [1, 0]


# ------------------------------------------------------------------ who repairs cars


def test_new_garage_registers_for_cars(django_user_model):
    user = django_user_model.objects.create_user(email="g@x.com", password="x", role="mechanic")
    assert post(user, "mechanics/register/", {
        "experience_years": 5, "serves_bike": False, "serves_car": False}).status_code == 400
    made = post(user, "mechanics/register/", {"experience_years": 5, "serves_bike": False, "serves_car": True})
    assert (made.data["serves_bike"], made.data["serves_car"]) == (False, True)


def test_approved_mechanic_needs_the_admin_to_start_cars(mechanic, mechanic_user, admin_user, django_user_model):
    MechanicProfile.objects.filter(pk=mechanic.pk).update(serves_car=False)
    user = django_user_model.objects.get(pk=mechanic_user.pk)
    # Neither of the other two doors opens it.
    auth_client(user).patch("/api/v1/mechanics/me/", {"serves_car": True}, format="json")
    post(user, "mechanics/register/", {"experience_years": 5, "serves_car": True})
    mechanic.refresh_from_db()
    assert not mechanic.serves_car
    asked = post(user, "mechanics/me/vehicles/", {"bike": True, "car": True})
    assert asked.data["requested_vehicle"] == "car" and not asked.data["serves_car"]
    path = f"mechanics/admin/{mechanic.pk}/vehicle-request/"
    assert post(user, path, {"approve": True}).status_code == 403
    assert post(admin_user, path, {"approve": True}).data["serves_car"] is True
    # Stopping needs nobody, and stopping both is refused.
    user = django_user_model.objects.get(pk=user.pk)
    assert post(user, "mechanics/me/vehicles/", {"bike": False, "car": True}).data["serves_bike"] is False
    user = django_user_model.objects.get(pk=user.pk)
    assert post(user, "mechanics/me/vehicles/", {"bike": False, "car": False}).status_code == 400


def test_chassis_number_is_checked(customer):
    body = {"brand": "Hyundai", "model": "i20", "year": 2020, "registration_number": "TN01AB1234"}
    assert post(customer, "cars/", {**body, "vin": "SHORT"}).status_code == 400
    assert post(customer, "cars/", {**body, "vin": "maLbb51 blcm123456"}).data["vin"] == "MALBB51BLCM123456"


# ------------------------------------------------------------------ showroom parts


def parts(booking):
    return f"bookings/{booking.id}/car-parts/"


def add_part(user, booking, name="Front strut", **extra):
    made = post(user, parts(booking), {"name": name, **extra})
    assert made.status_code == 200, made.data
    return made.data["parts"][-1]["id"]


def add_quote(user, booking, part, price, **extra):
    made = post(user, f"{parts(booking)}{part}/quotes/", {"showroom": "ABC Hyundai", "price": str(price), **extra})
    assert made.status_code == 200, made.data
    return next(p for p in made.data["parts"] if p["id"] == part)


def send_list(user, booking, *part_ids, labour="600"):
    return post(user, f"bookings/{booking.id}/repair-proposal/", {"items": [
        {"work_type": "suspension", "labour_amount": labour, "parts_amount": "0", "car_part_ids": list(part_ids)}]})


def approve(customer, booking, sent):
    return post(customer, f"bookings/{booking.id}/decide-repairs/",
                {"decisions": [{"id": o["id"], "decision": "approve"} for o in sent.data["repair_options"]]})


def test_part_from_phone_call_to_final_bill(job, customer, mechanic_user):
    soon = timezone.localdate() + timedelta(days=3)
    part = add_part(mechanic_user, job, part_number="54651", quantity=2)
    add_quote(mechanic_user, job, part, 2360, ready_on=str(soon))
    row = add_quote(mechanic_user, job, part, 1180, showroom="City Spares", kind="other_brand")
    assert [q["price"] for q in row["quotes"]] == ["1180.00", "2360.00"]
    act = f"{parts(job)}{part}/"
    # Not before the customer agrees.
    assert post(mechanic_user, act + "order/").status_code == 400
    sent = send_list(mechanic_user, job, part)
    assert sent.status_code == 200, sent.data
    # 2 x 2360 with GST is 2 x 2000 before GST: the customer is not taxed twice.
    assert sent.data["repair_options"][0]["parts_amount"] == "4000.00"
    shown = approve(customer, job, sent).data["car_parts"]
    assert shown[0]["showroom"] == "ABC Hyundai" and "quotes" not in shown[0]
    owner = auth_client(mechanic_user)
    blocked = set_status(owner, job.id, "repair_finished")
    assert blocked.status_code == 400 and "has not arrived" in blocked.data["detail"]
    ordered = post(mechanic_user, act + "order/")
    assert ordered.data["parts"][0]["status"] == "ordered"
    assert ordered.data["parts"][0]["expected_on"] == str(soon)
    assert Notification.objects.filter(user=customer, data__event="part_ordered").exists()
    late = soon + timedelta(days=2)
    assert post(mechanic_user, act + "date/", {"expected_on": str(late)}).status_code == 200
    assert Notification.objects.filter(user=customer, data__event="part_date_changed").count() == 1
    assert post(mechanic_user, act + "arrived/", {"bill_number": "B-77"}).data["parts"][0]["status"] == "arrived"
    assert set_status(owner, job.id, "repair_finished").status_code == 200
    bill = post(mechanic_user, f"bookings/{job.id}/estimate/", {"items": []})
    assert bill.status_code == 200, bill.data
    lines = {i["description"]: i["total_price"] for i in bill.data["estimate_items"]}
    assert lines["Front strut (genuine, no. 54651)"] == "4000.00"
    assert bill.data["total_amount"] == "5428.00"  # (4000 + 600) + 18%: the showroom price stays 4720
    assert bill.data["bill_change_pending"] is False


def test_changing_the_price_after_approval_needs_a_new_list(job, customer, mechanic_user):
    part = add_part(mechanic_user, job)
    add_quote(mechanic_user, job, part, 1180)
    row = add_quote(mechanic_user, job, part, 1770)
    approve(customer, job, send_list(mechanic_user, job, part))
    dearer = next(q["id"] for q in row["quotes"] if q["price"] == "1770.00")
    post(mechanic_user, f"{parts(job)}{part}/choose/", {"quote": dearer})
    assert post(mechanic_user, f"{parts(job)}{part}/order/").status_code == 400
    sent = send_list(mechanic_user, job, part)
    assert sent.data["repair_options"][-1]["parts_amount"] == "1500.00"
    approve(customer, job, sent)
    assert post(mechanic_user, f"{parts(job)}{part}/order/").status_code == 200
    # An ordered part cannot be dropped from a later list.
    assert send_list(mechanic_user, job).status_code == 400
    job.refresh_from_db()
    assert job.status == "in_service" and job.repair_options.filter(is_deleted=False).count() == 1


def test_part_needs_a_price_and_can_be_in_one_job_only(job, mechanic_user):
    part = add_part(mechanic_user, job)
    assert send_list(mechanic_user, job, part).status_code == 400
    add_quote(mechanic_user, job, part, 1180)
    twice = {"work_type": "suspension", "labour_amount": "1", "parts_amount": "0", "car_part_ids": [part]}
    assert post(mechanic_user, f"bookings/{job.id}/repair-proposal/", {"items": [twice, twice]}).status_code == 400
    assert send_list(mechanic_user, job, part + 999).status_code == 400


def test_others_cannot_see_or_change_parts(job, customer, admin_user, mechanic_user, django_user_model):
    part = add_part(mechanic_user, job)
    other = django_user_model.objects.create_user(email="o@x.com", password="x", role="mechanic")
    MechanicProfile.objects.create(user=other, approval_status="approved", serves_car=True)
    for user in (customer, other):
        assert auth_client(user).get(f"/api/v1/{parts(job)}").status_code == 403
        assert post(user, f"{parts(job)}{part}/quotes/", {"showroom": "X", "price": "1"}).status_code == 403


def test_bike_jobs_have_no_showroom_parts(booking, mechanic_user):
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    assert post(mechanic_user, parts(booking), {"name": "Chain"}).status_code == 400
    assert auth_client(mechanic_user).get(f"/api/v1/bookings/{booking.id}/").data["car_parts"] == []


def test_cancelling_tells_the_garage_about_ordered_parts(job, customer, mechanic_user):
    part = add_part(mechanic_user, job)
    add_quote(mechanic_user, job, part, 1180)
    approve(customer, job, send_list(mechanic_user, job, part))
    post(mechanic_user, f"{parts(job)}{part}/order/")
    assert post(mechanic_user, f"bookings/{job.id}/cancel/", {"reason": "Too slow"}).status_code == 200
    assert CarPart.objects.get(pk=part).status == "cancelled"
    told = Notification.objects.get(user=mechanic_user, data__event="parts_to_cancel")
    assert "Front strut" in told.body


def test_garage_adds_a_missing_chassis_number_once(job, mechanic_user):
    path = parts(job) + "vin/"
    job.car.vin = ""
    job.car.save()
    assert post(mechanic_user, path, {"vin": "MALBB51BLCM12345O"}).status_code == 400
    assert post(mechanic_user, path, {"vin": "MALBB51BLCM123456"}).data["vin"] == "MALBB51BLCM123456"
    assert post(mechanic_user, path, {"vin": "MALBB51BLCM123457"}).status_code == 400
