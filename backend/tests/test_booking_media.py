import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from conftest import auth_client


@pytest.mark.django_db
def test_customer_uploads_and_downloads_booking_media(booking, customer, mechanic_user):
    owner = auth_client(mechanic_user)
    accept = owner.post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    assert accept.status_code == 200, accept.data

    image = SimpleUploadedFile("issue.jpg", b"fake-booking-image", content_type="image/jpeg")
    cust = auth_client(customer)
    uploaded = cust.post(
        f"/api/v1/bookings/{booking.id}/upload_media/",
        {"file": image, "media_type": "issue", "caption": "Scratch on panel"},
        format="multipart",
    )
    assert uploaded.status_code == 201, uploaded.data
    media_id = uploaded.data[0]["id"]

    download = owner.get(f"/api/v1/bookings/{booking.id}/media/{media_id}/download/")
    assert download.status_code == 200


@pytest.mark.django_db
def test_booking_media_rejects_unsupported_file(booking, customer):
    bad = SimpleUploadedFile("notes.txt", b"hello", content_type="text/plain")
    res = auth_client(customer).post(
        f"/api/v1/bookings/{booking.id}/upload_media/",
        {"file": bad, "media_type": "issue"},
        format="multipart",
    )
    assert res.status_code == 400


@pytest.mark.django_db
def test_stranger_cannot_download_booking_media(booking, customer, other_customer):
    image = SimpleUploadedFile("issue.jpg", b"fake-booking-image", content_type="image/jpeg")
    cust = auth_client(customer)
    uploaded = cust.post(
        f"/api/v1/bookings/{booking.id}/upload_media/",
        {"file": image, "media_type": "issue"},
        format="multipart",
    )
    assert uploaded.status_code == 201, uploaded.data
    media_id = uploaded.data[0]["id"]
    denied = auth_client(other_customer).get(
        f"/api/v1/bookings/{booking.id}/media/{media_id}/download/"
    )
    assert denied.status_code in (403, 404)
