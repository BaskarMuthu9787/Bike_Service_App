"""A Skoda Slavia job from booking to payment, and the three ways to bring a part."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.bikes.models import Car
from apps.bookings.car_showrooms import brand_key
from apps.bookings.models import Booking, BookingLegAssignment, CarPart, CarShowroom
from apps.bookings.tasks import run_due_booking_timers
from apps.mechanics.models import MechanicProfile, MechanicWorkshopMember
from apps.notifications.models import Notification
from conftest import advance_workshop_visit_to_in_service, auth_client, set_status
from test_car_service import add_part, book, parts
from test_workflow_steps import pay_upi, post

pytestmark = pytest.mark.django_db


@pytest.fixture
def slavia(customer):
    return Car.objects.create(
        owner=customer, brand="Škoda", model="Slavia", variant="1.0 TSI", year=2023,
        registration_number="TN07DK4321", vin="TMBZZZPA1PG000123", created_by=customer,
    )


@pytest.fixture
def showrooms(mechanic):
    """Two Skoda places near the garage, and a Hyundai that must not show."""
    lat, lng = float(mechanic.base_latitude), float(mechanic.base_longitude)
    near = CarShowroom.objects.create(name="Skoda Near", brand="Skoda", latitude=lat + 0.05, longitude=lng, phone="044 1")
    far = CarShowroom.objects.create(name="Skoda Far", brand="SKODA", latitude=lat + 0.12, longitude=lng)
    CarShowroom.objects.create(name="Hyundai", brand="Hyundai", latitude=lat, longitude=lng)
    CarShowroom.objects.create(name="Skoda Madurai", brand="Skoda", latitude=9.92, longitude=78.11)
    return near, far


@pytest.fixture
def job(customer, slavia, mechanic, mechanic_user, mock_road_route):
    booking = book(customer, slavia, mechanic)
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    booking.refresh_from_db()
    return booking


def quote(user, booking, part, place, price="11800", **extra):
    made = post(user, f"{parts(booking)}{part}/quotes/",
                {"place": place.id, "showroom": place.name, "phone": place.phone, "price": price, **extra})
    assert made.status_code == 200, made.data


def send(user, booking, *ids, labour="1500"):
    sent = post(user, f"bookings/{booking.id}/repair-proposal/", {"items": [
        {"work_type": "suspension", "labour_amount": labour, "parts_amount": "0", "car_part_ids": list(ids)}]})
    assert sent.status_code == 200, sent.data
    return sent.data["repair_options"][0]


def say_yes(customer, booking, option, self_collect=()):
    done = post(customer, f"bookings/{booking.id}/decide-repairs/", {
        "decisions": [{"id": option["id"], "decision": "approve"}], "self_collect_part_ids": list(self_collect)})
    assert done.status_code == 200, done.data
    return done.data


def act(user, booking, part, action, **body):
    return post(user, f"{parts(booking)}{part}/{action}/", body)


def finish_and_bill(mechanic_user, booking):
    assert set_status(auth_client(mechanic_user), booking.id, "repair_finished").status_code == 200
    bill = post(mechanic_user, f"bookings/{booking.id}/estimate/", {"items": []})
    assert bill.status_code == 200, bill.data
    assert bill.data["bill_change_pending"] is False
    return bill.data


# ------------------------------------------------------------------ the whole story


def test_skoda_slavia_waits_a_week_and_a_colleague_brings_the_part(
    job, customer, mechanic, mechanic_user, colleague_user, showrooms
):
    near, _far = showrooms
    week = timezone.localdate() + timedelta(days=7)
    part = add_part(mechanic_user, job, "Front shock absorber")
    quote(mechanic_user, job, part, near, ready_on=str(week))
    option = send(mechanic_user, job, part)
    # 11800 with GST = 10000. The trip is 5 km x ₹10 = ₹50.
    assert option["parts_amount"] == "10050.00"
    say_yes(customer, job, option)
    assert act(mechanic_user, job, part, "order").status_code == 200

    # Nothing to do until the day comes. Then the garage is asked once.
    assert run_due_booking_timers()["parts_due"] == 0
    CarPart.objects.filter(pk=part).update(expected_on=timezone.localdate())
    assert run_due_booking_timers()["parts_due"] == 1
    assert run_due_booking_timers()["parts_due"] == 0

    member = MechanicWorkshopMember.objects.get(member_user=colleague_user)
    sent = act(mechanic_user, job, part, "colleague", member=member.id)
    assert sent.status_code == 200, sent.data
    assert sent.data["parts"][0]["run_status"] == "pending"
    assert act(colleague_user, job, part, "collected").status_code == 403  # not accepted yet
    assert post(colleague_user, f"bookings/{job.id}/respond-leg/", {"action": "accept"}).status_code == 200
    seen = auth_client(colleague_user).get(f"/api/v1/bookings/{job.id}/").data
    assert seen["customer_contact"] is None  # a showroom trip needs no customer phone
    assert seen["car_parts"][0]["place"]["lat"] == pytest.approx(float(near.latitude), abs=1e-5)

    assert act(colleague_user, job, part, "collected").data["status"] == "collected"
    assert set_status(auth_client(mechanic_user), job.id, "repair_finished").status_code == 400
    assert act(colleague_user, job, part, "handed-over").data["status"] == "arrived"
    run = BookingLegAssignment.objects.get(booking=job)
    assert (run.status, run.payout_amount) == ("completed", Decimal("50.00"))
    assert post(mechanic_user, f"bookings/{job.id}/confirm-leg-payout/", {"assignment_id": run.id}).status_code == 200

    bill = finish_and_bill(mechanic_user, job)
    lines = {i["description"]: (i["item_type"], i["total_price"]) for i in bill["estimate_items"]}
    assert lines["Front shock absorber (genuine)"] == ("part", "10000.00")
    assert lines["Collecting parts from Skoda Near (5.00 km)"] == ("other", "50.00")
    assert bill["total_amount"] == "13629.00"  # (1500 + 10000 + 50) + 18%
    job.refresh_from_db()
    pay_upi(customer, mechanic_user, job)
    assert job.status == "closed" and job.amount_due == 0
    for event in ("part_ordered", "part_collected", "part_arrived"):
        assert Notification.objects.filter(user=customer, data__event=event).count() == 1


def test_car_owner_collects_and_pays_the_showroom(job, customer, mechanic_user, showrooms):
    part = add_part(mechanic_user, job)
    quote(mechanic_user, job, part, showrooms[0])
    option = send(mechanic_user, job, part)
    shown = say_yes(customer, job, option, self_collect=[part])
    assert shown["repair_options"][0]["parts_amount"] == "0.00"
    assert shown["car_parts"][0]["collect_by"] == "customer"
    assert act(mechanic_user, job, part, "order").status_code == 200
    told = Notification.objects.get(user=customer, data__event="part_ordered")
    assert "₹11800.00 there" in told.body and "Skoda Near" in told.body
    assert act(mechanic_user, job, part, "collected").status_code == 403  # the car owner has it, not the garage
    assert act(customer, job, part, "collected").status_code == 200
    assert act(customer, job, part, "handed-over").status_code == 403  # only the garage confirms
    assert act(mechanic_user, job, part, "arrived").status_code == 200
    bill = finish_and_bill(mechanic_user, job)
    assert [i["item_type"] for i in bill["estimate_items"]] == ["labour"]
    assert bill["total_amount"] == "1770.00"


def test_showroom_delivery_costs_no_trip(job, customer, mechanic_user, showrooms):
    part = add_part(mechanic_user, job)
    quote(mechanic_user, job, part, showrooms[0])
    assert act(mechanic_user, job, part, "collect-by", collect_by="delivery").status_code == 200
    assert send(mechanic_user, job, part)["parts_amount"] == "10000.00"


# ------------------------------------------------------------------ money logic


def test_two_parts_from_one_showroom_are_one_trip(job, customer, mechanic_user, colleague_user, showrooms):
    near, far = showrooms
    one, two, other = (add_part(mechanic_user, job, n) for n in ("Strut", "Bush", "Horn"))
    quote(mechanic_user, job, one, near, "1180")
    quote(mechanic_user, job, two, near, "1180")
    quote(mechanic_user, job, other, far, "1180")
    option = send(mechanic_user, job, one, two, other)
    assert option["parts_amount"] == "3100.00"  # 3 x 1000 + two trips of 50
    say_yes(customer, job, option)
    for part in (one, two, other):
        act(mechanic_user, job, part, "order")
    member = MechanicWorkshopMember.objects.get(member_user=colleague_user)
    act(mechanic_user, job, one, "colleague", member=member.id)
    run = BookingLegAssignment.objects.get(booking=job)
    assert set(run.car_parts.values_list("name", flat=True)) == {"Strut", "Bush"}
    post(colleague_user, f"bookings/{job.id}/respond-leg/", {"action": "accept"})
    act(colleague_user, job, one, "handed-over")
    run.refresh_from_db()
    assert run.status == "active"  # one part is still out
    act(colleague_user, job, two, "handed-over")
    run.refresh_from_db()
    assert run.status == "completed"
    assert CarPart.objects.get(pk=other).status == "ordered"


def test_owner_collecting_one_part_takes_the_whole_showroom_trip(job, customer, mechanic_user, showrooms):
    near, far = showrooms
    one, two, other = (add_part(mechanic_user, job, n) for n in ("Strut", "Bush", "Horn"))
    for part, place in ((one, near), (two, near), (other, far)):
        quote(mechanic_user, job, part, place, "1180")
    option = send(mechanic_user, job, one, two, other)
    shown = say_yes(customer, job, option, self_collect=[two])
    assert shown["repair_options"][0]["parts_amount"] == "1050.00"
    assert [p["collect_by"] for p in shown["car_parts"]] == ["customer", "customer", "garage"]


def test_changing_who_collects_after_approval_needs_a_new_list(job, customer, mechanic_user, showrooms):
    part = add_part(mechanic_user, job)
    quote(mechanic_user, job, part, showrooms[0])
    say_yes(customer, job, send(mechanic_user, job, part))
    act(mechanic_user, job, part, "collect-by", collect_by="customer")
    refused = act(mechanic_user, job, part, "order")
    assert refused.status_code == 400 and "Send the repair list again" in refused.data["detail"]


def test_cancelling_the_booking_stops_the_colleague(job, customer, mechanic_user, colleague_user, showrooms):
    part = add_part(mechanic_user, job)
    quote(mechanic_user, job, part, showrooms[0])
    say_yes(customer, job, send(mechanic_user, job, part))
    act(mechanic_user, job, part, "order")
    act(mechanic_user, job, part, "colleague", member=MechanicWorkshopMember.objects.get(member_user=colleague_user).id)
    post(customer, f"bookings/{job.id}/cancel/", {"reason": "Sold the car"})
    assert BookingLegAssignment.objects.get(booking=job).status == "cancelled"
    # The customer pays for the ordered part, so the garage still brings it.
    assert CarPart.objects.get(pk=part).status == "ordered"


# ------------------------------------------------------------------ map


def test_map_shows_only_this_brand_nearest_first(job, customer, mechanic_user, showrooms):
    for user in (mechanic_user, customer):
        data = auth_client(user).get(f"/api/v1/bookings/{job.id}/showrooms/").data
        assert [s["name"] for s in data["showrooms"]] == ["Skoda Near", "Skoda Far"]
    first = data["showrooms"][0]
    assert first["km"] == pytest.approx(5.6, abs=0.1) and Decimal(first["collect_fee"]) > 50


def test_a_garage_adds_a_showroom_for_itself_only(job, customer, mechanic_user, django_user_model, showrooms):
    path = f"bookings/{job.id}/showrooms/"
    body = {"name": "My spares", "latitude": "13.01", "longitude": "80.25"}
    assert post(customer, path, body).status_code == 403
    made = post(mechanic_user, path, body)
    assert made.status_code == 201 and "My spares" in [s["name"] for s in made.data["showrooms"]]
    mine = CarShowroom.objects.get(name="My spares")
    # Another garage neither sees it nor can quote from it.
    user = django_user_model.objects.create_user(email="o@x.com", password="x", role="mechanic")
    other = MechanicProfile.objects.create(
        user=user, approval_status="approved", serves_car=True, base_latitude="13.0", base_longitude="80.2")
    Booking.objects.filter(pk=job.pk).update(mechanic=other)
    names = [s["name"] for s in auth_client(user).get(f"/api/v1/{path}").data["showrooms"]]
    assert "My spares" not in names
    part = add_part(user, job)
    assert act(user, job, part, "quotes", place=mine.id, showroom="x", price="10").status_code == 400
    assert auth_client(mechanic_user).get(f"/api/v1/{path}").status_code == 404


def test_shop_owner_and_stranger_see_nothing(job, shop_owner_user, other_customer, showrooms):
    for user in (shop_owner_user, other_customer):
        assert auth_client(user).get(f"/api/v1/bookings/{job.id}/showrooms/").status_code == 404
        assert act(user, job, 1, "collected").status_code == 404


def test_brand_names_match_however_they_are_typed():
    assert brand_key("Škoda") == brand_key("SKODA ") == "skoda"
    assert brand_key("Maruti") == brand_key("Maruti Suzuki") and brand_key("VW") == "volkswagen"
    assert brand_key("Mahindra & Mahindra") == brand_key("Mahindra")


def test_chennai_list_loads_and_has_skoda():
    call_command("seed_showrooms")
    call_command("seed_showrooms")
    assert CarShowroom.objects.count() == 50
    assert CarShowroom.objects.filter(brand_key="skoda").count() == 4


@pytest.mark.parametrize("km, fee", [("0.5", "50.00"), ("5", "50.00"), ("5.1", "51.00"), ("10", "100.00")])
def test_a_car_showroom_trip_costs_at_least_50(km, fee):
    from apps.bookings.logistics import fee_from_km

    assert fee_from_km(Decimal(km), "car") == Decimal(fee)
