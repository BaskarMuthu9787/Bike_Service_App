"""Showroom login: who gets in, what they may see, and how they answer a garage."""

import io
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image

from apps.accounts.models import User
from apps.bookings.models import CarPart, CarPartAsk, CarShowroom, CarShowroomStaff
from apps.notifications.models import Notification
from conftest import auth_client
from test_car_service import add_part, parts
from test_car_showrooms import act, finish_and_bill, job, quote, say_yes, send, showrooms, slavia  # noqa: F401
from test_workflow_steps import post

pytestmark = pytest.mark.django_db
ME = "car-showroom/"


@pytest.fixture(autouse=True)
def own_media(settings, tmp_path):
    """Test photos never land in the real media folder."""
    settings.STORAGES = {
        **settings.STORAGES,
        "default": {
            "BACKEND": "django.core.files.storage.FileSystemStorage",
            "OPTIONS": {"location": tmp_path, "base_url": "/media/"},
        },
    }


def get(user, path):
    return auth_client(user).get(f"/api/v1/{path}")


def picture(fmt="JPEG", size=(2400, 1200), gps=False):
    out = io.BytesIO()
    exif = Image.Exif()
    if gps:
        exif[0x8825] = {1: "N", 2: (13.0, 2.0, 0.0)}
        exif[0x010E] = "secret"
    Image.new("RGB", size, "red").save(out, fmt, **({"exif": exif} if gps else {}))
    return SimpleUploadedFile("p.jpg", out.getvalue(), content_type="image/jpeg")


def send_photo(user, path, file, method="post"):
    return getattr(auth_client(user), method)(f"/api/v1/{path}", {"photo": file}, format="multipart")


def staff(place, email, status="approved"):
    user = User.objects.create_user(email=email, password="x", role="car_showroom", first_name="Divya")
    CarShowroomStaff.objects.create(user=user, showroom=place, approval_status=status)
    return user


@pytest.fixture
def near_staff(showrooms):  # noqa: F811
    return staff(showrooms[0], "near@x.com")


@pytest.fixture
def far_staff(showrooms):  # noqa: F811
    return staff(showrooms[1], "far@x.com")


def ask(mechanic_user, booking, part, *places):
    return act(mechanic_user, booking, part, "ask", showrooms=[p.id for p in places])


# ------------------------------------------------------------------ getting in


def test_sign_up_keeps_the_chosen_role_but_never_admin(api_client):
    body = {"password": "Longpass@1", "first_name": "A"}
    for role in ("mechanic", "shop_owner", "car_showroom"):
        made = api_client.post("/api/v1/auth/register/", {**body, "email": f"{role}@x.com", "role": role}, format="json")
        assert made.status_code == 201 and made.data["user"]["role"] == role
    for role in ("admin", "super_admin"):
        assert api_client.post("/api/v1/auth/register/", {**body, "email": f"{role}@x.com", "role": role}, format="json").status_code == 400
    plain = api_client.post("/api/v1/auth/register/", {**body, "email": "c@x.com"}, format="json")
    assert plain.data["user"]["role"] == "customer"


def test_joining_needs_an_admin(showrooms, admin_user, customer):  # noqa: F811
    user = User.objects.create_user(email="s@x.com", password="x", role="car_showroom")
    assert get(user, ME + "me/").data["approval_status"] is None
    near = showrooms[0]
    assert {c["name"] for c in get(user, ME + "choices/?brand=Škoda").data} == {"Skoda Near", "Skoda Far", "Skoda Madurai"}
    assert post(user, ME + "me/", {"showroom": near.id}).data["approval_status"] == "pending"
    assert post(user, ME + "me/", {"showroom": near.id}).status_code == 400
    assert get(user, ME + "requests/").status_code == 403
    assert auth_client(user).patch(f"/api/v1/{ME}me/", {"name": "Mine now"}, format="json").status_code == 403
    row = get(admin_user, ME + "admin/").data[0]
    assert get(customer, ME + "admin/").status_code == 403
    path = f"{ME}admin/{row['id']}/decide/"
    assert post(user, path, {"approve": True}).status_code == 403
    assert post(admin_user, path, {"approve": False}).status_code == 400  # a reason is needed
    assert post(admin_user, path, {"approve": False, "reason": "Wrong person"}).status_code == 200
    assert post(user, ME + "me/", {"showroom": near.id}).status_code == 201  # may try again
    assert post(admin_user, path, {"approve": True}).status_code == 200
    assert get(user, ME + "requests/").data == []


def test_a_new_showroom_is_on_the_map_only_after_approval(job, mechanic_user, admin_user):  # noqa: F811
    user = User.objects.create_user(email="s@x.com", password="x", role="car_showroom")
    lat, lng = job.mechanic.base_latitude, job.mechanic.base_longitude
    post(user, ME + "me/", {"name": "New Skoda", "brand": "Škoda", "latitude": str(lat), "longitude": str(lng)})
    names = lambda: [s["name"] for s in get(mechanic_user, f"bookings/{job.id}/showrooms/").data["showrooms"]]  # noqa: E731
    assert "New Skoda" not in names()
    post(admin_user, f"{ME}admin/{CarShowroomStaff.objects.get().id}/decide/", {"approve": True})
    assert "New Skoda" in names()


def test_showroom_keeps_its_details(near_staff, showrooms, job, mechanic_user):  # noqa: F811
    client = auth_client(near_staff)
    done = client.patch(f"/api/v1/{ME}me/", {"hours": "9 to 6", "phone": "044 99", "brand": "BMW", "photo": picture()}, format="multipart")
    assert done.status_code == 200, done.data
    place = CarShowroom.objects.get(pk=showrooms[0].pk)
    assert (place.hours, place.phone, place.brand) == ("9 to 6", "044 99", "Skoda")
    row = get(mechanic_user, f"bookings/{job.id}/showrooms/").data["showrooms"][0]
    assert row["has_login"] and row["hours"] == "9 to 6" and row["photo"].startswith("/media/car_showrooms/")


# ------------------------------------------------------------------ asking and answering


def test_ask_answer_order_ready_collect(job, customer, mechanic_user, near_staff, far_staff, showrooms):  # noqa: F811
    near, far = showrooms
    part = add_part(mechanic_user, job)
    assert ask(mechanic_user, job, part, near, far).status_code == 200
    ask(mechanic_user, job, part, near)  # asking twice sends one message
    assert Notification.objects.filter(user=near_staff, data__event="part_asked").count() == 1

    request = get(near_staff, ME + "requests/").data[0]
    seen = str(request)
    assert request["car"] == "Škoda Slavia 1.0 TSI" and request["vin"] == "TMBZZZPA1PG000123"
    for secret in (customer.full_name, customer.email, customer.phone, "TN07DK4321", "Adyar"):
        assert not secret or str(secret) not in seen

    path = f"{ME}requests/{request['id']}/answer/"
    assert post(far_staff, path, {"price": "1"}).status_code == 404  # not their request
    assert post(near_staff, path, {}).status_code == 400
    week = timezone.localdate() + timedelta(days=7)
    assert post(near_staff, path, {"price": "11800", "ready_on": str(week)}).data["status"] == "answered"
    assert post(near_staff, path, {"price": "11200", "ready_on": str(week)}).status_code == 200  # a better price
    far_ask = get(far_staff, ME + "requests/").data[0]["id"]
    assert post(far_staff, f"{ME}requests/{far_ask}/answer/", {"no_stock": True}).data["status"] == "no_stock"

    row = get(mechanic_user, parts(job)).data["parts"][0]
    assert [q["price"] for q in row["quotes"]] == ["11200.00"]
    assert {a["name"]: a["status"] for a in row["asks"]} == {"Skoda Near": "answered", "Skoda Far": "no_stock"}

    option = send(mechanic_user, job, part)
    assert post(near_staff, path, {"price": "20000"}).status_code == 400  # the customer sees it now
    say_yes(customer, job, option, self_collect=[part])
    act(mechanic_user, job, part, "order")
    order = get(near_staff, ME + "orders/").data[0]
    assert (order["total"], order["collect_by"], order["expected_on"]) == ("11200.00", "customer", week)
    assert get(far_staff, ME + "orders/").data == []
    assert post(far_staff, f"{ME}orders/{part}/ready/").status_code == 404

    later = week + timedelta(days=2)
    assert post(near_staff, f"{ME}orders/{part}/date/", {"expected_on": str(later)}).status_code == 200
    assert CarPart.objects.get(pk=part).expected_on == later
    assert post(near_staff, f"{ME}orders/{part}/ready/").data["ready"] is True
    assert post(near_staff, f"{ME}orders/{part}/ready/").status_code == 400
    assert Notification.objects.filter(user=customer, data__event="part_ready").count() == 1
    assert Notification.objects.filter(user=mechanic_user, data__event="part_ready").count() == 1
    shown = get(customer, f"bookings/{job.id}/").data["car_parts"][0]
    assert shown["ready"] is True
    assert act(customer, job, part, "collected").status_code == 200


def test_other_showrooms_are_told_when_one_wins(job, customer, mechanic_user, near_staff, far_staff, showrooms):  # noqa: F811
    near, far = showrooms
    part = add_part(mechanic_user, job)
    ask(mechanic_user, job, part, near, far)
    quote(mechanic_user, job, part, near)  # a phone price still works, login or not
    say_yes(customer, job, send(mechanic_user, job, part))
    act(mechanic_user, job, part, "order")
    assert CarPartAsk.objects.get(showroom=far).status == "closed"
    late = CarPartAsk.objects.get(showroom=far)
    assert post(far_staff, f"{ME}requests/{late.id}/answer/", {"price": "5"}).status_code == 400
    assert get(near_staff, ME + "orders/").data[0]["price"] == "11800.00"
    post(mechanic_user, f"bookings/{job.id}/cancel/", {"reason": "Cannot do it"})
    assert Notification.objects.filter(user=near_staff, data__event="order_cancelled").count() == 1


def test_only_showrooms_with_a_login_can_be_asked(job, mechanic_user, customer, showrooms):  # noqa: F811
    part = add_part(mechanic_user, job)
    assert ask(mechanic_user, job, part, showrooms[0]).status_code == 400
    staff(showrooms[0], "p@x.com", "pending")
    assert ask(mechanic_user, job, part, showrooms[0]).status_code == 400
    assert ask(customer, job, part, showrooms[0]).status_code == 403


# ------------------------------------------------------------------ photos


def test_photos_are_private_small_and_without_place_data(
    job, customer, mechanic_user, near_staff, far_staff, other_customer, showrooms  # noqa: F811
):
    near = showrooms[0]
    part = add_part(mechanic_user, job)
    path = f"{parts(job)}{part}/photo/"
    assert send_photo(mechanic_user, path, picture(gps=True)).status_code == 200
    assert send_photo(customer, path, picture()).status_code == 403
    assert get(near_staff, f"{ME}parts/{part}/photo/").status_code == 404  # not asked yet
    ask(mechanic_user, job, part, near)
    shown = get(near_staff, f"{ME}parts/{part}/photo/")
    assert shown.status_code == 200
    saved = Image.open(io.BytesIO(b"".join(shown.streaming_content)))
    assert max(saved.size) == 1600 and not saved.getexif()
    assert get(far_staff, f"{ME}parts/{part}/photo/").status_code == 404
    assert get(customer, path).status_code == 200
    assert get(other_customer, path).status_code == 404

    from apps.core.media_views import public_media
    from django.http import Http404
    from django.test import RequestFactory

    with pytest.raises(Http404):
        public_media(RequestFactory().get("/"), CarPart.objects.get(pk=part).photo.name)


def test_wrong_files_are_refused(job, mechanic_user):  # noqa: F811
    part = add_part(mechanic_user, job)
    path = f"{parts(job)}{part}/photo/"
    for bad in (
        SimpleUploadedFile("x.jpg", b"<script>alert(1)</script>", content_type="image/jpeg"),
        SimpleUploadedFile("x.svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>", content_type="image/svg+xml"),
        picture("GIF", (5, 5)),
    ):
        assert send_photo(mechanic_user, path, bad).status_code == 400
    assert auth_client(mechanic_user).post(f"/api/v1/{path}", {}, format="multipart").status_code == 400


def test_showroom_adds_its_bill(job, customer, mechanic_user, near_staff, showrooms):  # noqa: F811
    part = add_part(mechanic_user, job)
    quote(mechanic_user, job, part, showrooms[0])
    say_yes(customer, job, send(mechanic_user, job, part))
    assert post(near_staff, f"{ME}orders/{part}/bill/", {"bill_number": "B1"}).status_code == 404  # not ordered yet
    act(mechanic_user, job, part, "order")
    made = auth_client(near_staff).post(
        f"/api/v1/{ME}orders/{part}/bill/", {"bill_number": "B-9", "photo": picture()}, format="multipart")
    assert made.data["has_bill_photo"] is True and made.data["bill_number"] == "B-9"
    assert get(mechanic_user, f"{parts(job)}{part}/bill-photo/").status_code == 200
    act(mechanic_user, job, part, "arrived")
    assert CarPart.objects.get(pk=part).bill_number == "B-9"  # not wiped by an empty box
    finish_and_bill(mechanic_user, job)
