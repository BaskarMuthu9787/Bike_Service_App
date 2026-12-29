import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from conftest import auth_client


@pytest.mark.django_db
def test_customer_and_mechanic_can_chat_after_accept(booking, customer, mechanic_user, other_customer):
    owner = auth_client(mechanic_user)
    accept = owner.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200, accept.data

    cust = auth_client(customer)
    sent = cust.post(
        f"/api/v1/chat/{booking.id}/",
        {"body": "When will you arrive?"},
        format="json",
    )
    assert sent.status_code == 201, sent.data
    assert sent.data["body"] == "When will you arrive?"

    history = owner.get(f"/api/v1/chat/{booking.id}/")
    assert history.status_code == 200
    assert any(row["body"] == "When will you arrive?" for row in history.data)

    stranger = auth_client(other_customer)
    forbidden = stranger.get(f"/api/v1/chat/{booking.id}/")
    assert forbidden.status_code == 403


@pytest.mark.django_db
def test_empty_chat_message_rejected(booking, customer):
    client = auth_client(customer)
    res = client.post(f"/api/v1/chat/{booking.id}/", {"body": "   "}, format="json")
    assert res.status_code == 400


@pytest.mark.django_db
def test_chat_image_upload_and_download(booking, customer, mechanic_user):
    owner = auth_client(mechanic_user)
    owner.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")

    image = SimpleUploadedFile("issue.jpg", b"fake-image-bytes", content_type="image/jpeg")
    cust = auth_client(customer)
    sent = cust.post(
        f"/api/v1/chat/{booking.id}/",
        {"body": "Photo of issue", "file": image},
        format="multipart",
    )
    assert sent.status_code == 201, sent.data
    assert sent.data["message_type"] == "image"
    message_id = sent.data["id"]

    download = owner.get(f"/api/v1/chat/{booking.id}/messages/{message_id}/download/")
    assert download.status_code == 200


@pytest.mark.django_db
def test_chat_rejects_unsupported_file(booking, customer):
    bad = SimpleUploadedFile("virus.exe", b"MZ", content_type="application/octet-stream")
    client = auth_client(customer)
    res = client.post(
        f"/api/v1/chat/{booking.id}/",
        {"file": bad},
        format="multipart",
    )
    assert res.status_code == 400
