"""Problems found by signing in as customer, mechanic and colleague."""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from rest_framework.test import APIClient

from apps.bookings.models import Booking, BookingLegAssignment
from apps.chat.models import ChatMessage, ChatRoom
from apps.mechanics.models import MechanicWorkshopMember
from apps.notifications.models import Notification
from conftest import (
    accept_pickup_booking,
    advance_workshop_visit_to_in_service,
    approve_repairs_and_finish,
    auth_client,
    create_pickup_booking,
)

pytestmark = pytest.mark.django_db


def bill(mechanic_user, booking, items):
    return auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/estimate/", {"items": items}, format="json"
    )


def labour(price):
    return {"item_type": "labour", "description": "Work", "quantity": 1, "unit_price": str(price)}


@pytest.fixture
def repaired(booking, mechanic_user, customer):
    """₹650 of approved work, finished and ready to bill."""
    advance_workshop_visit_to_in_service(mechanic_user, booking)
    return approve_repairs_and_finish(mechanic_user, customer, booking)


def pay(customer, booking):
    return auth_client(customer).post(
        "/api/v1/payments/upi/init/",
        {"booking_id": booking.id, "purpose": "final", "channel": "gpay"},
        format="json",
    )


@pytest.mark.parametrize("items", [[], [labour(650)], [labour(500)]])
def test_bill_within_the_approved_amount_can_be_paid(repaired, customer, mechanic_user, items):
    assert bill(mechanic_user, repaired, items).data["bill_change_pending"] is False
    assert pay(customer, repaired).status_code == 201


def test_bill_above_the_approved_amount_needs_a_new_yes(repaired, customer, mechanic_user):
    sent = bill(mechanic_user, repaired, [labour(849)])
    assert sent.data["bill_change_pending"] is True
    assert pay(customer, repaired).status_code == 400
    alert = Notification.objects.filter(user=customer, data__event="bill_changed").get()
    assert "799.50" in alert.body and alert.data["screen"] == "billing"
    accepted = auth_client(customer).post(f"/api/v1/bookings/{repaired.id}/approve-bill/")
    assert accepted.data["bill_change_pending"] is False
    assert pay(customer, repaired).status_code == 201


def test_lowering_a_too_high_bill_does_not_skip_the_question(repaired, customer, mechanic_user):
    bill(mechanic_user, repaired, [labour(2000)])
    path = f"/api/v1/bookings/{repaired.id}/adjust-bill/"
    owner = auth_client(mechanic_user)
    still_high = owner.post(path, {"items": [labour(900)]}, format="json")
    assert still_high.data["bill_change_pending"] is True
    approved = owner.post(path, {"items": [labour(650)]}, format="json")
    assert approved.data["bill_change_pending"] is False


@pytest.fixture
def run(api_client, customer, bike, mechanic, mechanic_user, colleague_user, mock_road_route):
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    booking = accept_pickup_booking(mechanic_user, booking) or booking
    member = MechanicWorkshopMember.objects.get(member_user=colleague_user)
    assigned = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/assign-leg/",
        {"leg": "pickup_inbound", "member_id": member.id},
        format="json",
    )
    assert assigned.status_code == 200, assigned.data
    return booking


def respond(user, booking, action):
    return auth_client(user).post(
        f"/api/v1/bookings/{booking.id}/respond-leg/", {"action": action}, format="json"
    )


def test_colleague_sees_the_phone_only_while_the_run_is_active(
    run, customer, mechanic_user, colleague_user
):
    path = f"/api/v1/bookings/{run.id}/"
    colleague = auth_client(colleague_user)
    Booking.objects.filter(pk=run.pk).update(drop_contact_phone="9111111111")

    before = colleague.get(path).data
    assert before["customer_contact"] == {"name": customer.full_name, "phone": ""}
    assert before["drop_contact_phone"] == ""

    accepted = respond(colleague_user, run, "accept").data
    assert accepted["customer_contact"]["phone"] == customer.phone
    assert colleague.get(path).data["customer_contact"]["phone"] == customer.phone

    BookingLegAssignment.objects.filter(booking=run).update(status="completed")
    assert colleague.get(path).status_code == 404
    assert auth_client(mechanic_user).get(path).data["customer_contact"] is None


def test_declining_a_run_does_not_reveal_the_phone(run, customer, colleague_user):
    declined = respond(colleague_user, run, "decline")
    assert declined.status_code == 200
    assert not declined.data["customer_contact"]


def upload(user, booking, name="issue.jpg", content_type="image/jpeg"):
    return auth_client(user).post(
        f"/api/v1/bookings/{booking.id}/upload_media/",
        {"file": SimpleUploadedFile(name, b"photo", content_type=content_type)},
        format="multipart",
    )


def test_photo_address_needs_sign_in(booking, customer, colleague_user):
    row = upload(customer, booking).data[0]
    assert "/media/booking_media" not in row["file"] and row["filename"].endswith(".jpg")
    assert APIClient().get(row["file"]).status_code == 401
    assert auth_client(colleague_user).get(row["file"]).status_code == 404
    assert auth_client(customer).get(row["file"]).status_code == 200


def test_media_folder_hides_private_files(rf, settings, tmp_path):
    from django.http import Http404

    from apps.core.media_views import public_media

    settings.MEDIA_ROOT = tmp_path
    for folder in ("booking_media", "chat", "mechanic_docs", "banners"):
        (tmp_path / folder).mkdir()
        (tmp_path / folder / "a.jpg").write_bytes(b"x")
    assert public_media(rf.get("/"), "banners/a.jpg").status_code == 200
    for path in (
        "booking_media/a.jpg",
        "banners/../booking_media/a.jpg",
        "Booking_Media/a.jpg",
        "banners\\..\\chat\\a.jpg",
        "./mechanic_docs/a.jpg",
        "//chat/a.jpg",
    ):
        with pytest.raises(Http404):
            public_media(rf.get("/"), path)


@pytest.mark.parametrize("name,kind", [("IMG_1.MOV", "video"), ("IMG_2.HEIC", "image")])
def test_iphone_files_without_a_type_are_accepted(booking, customer, name, kind):
    assert upload(customer, booking, name, "application/octet-stream").status_code == 201
    sent = auth_client(customer).post(
        f"/api/v1/chat/{booking.id}/",
        {"file": SimpleUploadedFile(name, b"x", content_type="application/octet-stream")},
        format="multipart",
    )
    assert sent.data["message_type"] == kind


def test_long_chat_shows_the_newest_messages(booking, customer):
    room = ChatRoom.objects.create(booking=booking)
    ChatMessage.objects.bulk_create(
        ChatMessage(room=room, sender=customer, body=f"m{n}") for n in range(230)
    )
    client = auth_client(customer)
    page = client.get(f"/api/v1/chat/{booking.id}/").data
    assert [page[0]["body"], page[-1]["body"], len(page)] == ["m30", "m229", 200]
    older = client.get(f"/api/v1/chat/{booking.id}/?before={page[0]['id']}").data
    assert [older[0]["body"], older[-1]["body"]] == ["m0", "m29"]
    assert client.get("/api/v1/chat/999999/").status_code == 404


def test_chat_message_alerts_the_other_side_once(booking, customer, mechanic_user):
    path = f"/api/v1/chat/{booking.id}/"
    sender = auth_client(customer)
    alerts = Notification.objects.filter(data__event="chat_message")
    sender.post(path, {"body": "first"}, format="json")
    sender.post(path, {"body": "second"}, format="json")
    alert = alerts.get()
    assert alert.user_id == mechanic_user.id and alert.body.endswith("second")
    auth_client(mechanic_user).get(path)  # opening the chat clears it
    assert not alerts.filter(is_read=False).exists()
    sender.post(path, {"body": "third"}, format="json")
    assert alerts.filter(is_read=False).count() == 1


@pytest.mark.parametrize("status,code", [("paid", 400), ("return_delivered", 201), ("closed", 201)])
def test_review_only_after_the_vehicle_is_back(booking, customer, status, code):
    Booking.objects.filter(pk=booking.pk).update(status=status)
    made = auth_client(customer).post(
        "/api/v1/reviews/", {"booking": booking.id, "rating": 5}, format="json"
    )
    assert made.status_code == code


@pytest.mark.parametrize(
    "fee,pay", [("0", "50.00"), ("18.36", "50.00"), ("100", "50.00"), ("240", "120.00")]
)
def test_colleague_earns_half_the_fee_but_at_least_50(run, mechanic_user, colleague_user, fee, pay):
    from apps.bookings.leg_assignments import maybe_complete_leg_assignment

    respond(colleague_user, run, "accept")
    Booking.objects.filter(pk=run.pk).update(pickup_fee=fee)
    run.refresh_from_db()
    maybe_complete_leg_assignment(run, "in_service", colleague_user)
    done = BookingLegAssignment.objects.get(booking=run)
    assert (done.status, str(done.payout_amount)) == ("completed", pay)
    assert pay in Notification.objects.get(user=mechanic_user, title__startswith="Pay colleague").body
    told = Notification.objects.get(user=colleague_user, title="Run completed")
    assert pay in told.body and told.data["screen"] == "runs"
