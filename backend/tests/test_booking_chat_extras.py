import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.bookings.models import Booking
from conftest import auth_client


@pytest.mark.django_db
def test_mechanic_can_reject_requested_booking(booking, mechanic_user):
    res = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/reject/",
        {"reason": "Too far"},
        format="json",
    )
    assert res.status_code == 200, res.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.REJECTED


@pytest.mark.django_db
def test_customer_can_cancel_after_accept_with_reason(booking, customer, mechanic_user):
    accept = auth_client(mechanic_user).post(
        f"/api/v1/bookings/{booking.id}/accept/",
        {},
        format="json",
    )
    assert accept.status_code == 200
    cancel = auth_client(customer).post(
        f"/api/v1/bookings/{booking.id}/cancel/",
        {"reason": "Changed mind"},
        format="json",
    )
    assert cancel.status_code == 200, cancel.data
    booking.refresh_from_db()
    assert booking.status == Booking.Status.CANCELLED
    assert booking.cancellation_reason == "Changed mind"


@pytest.mark.django_db
def test_chat_pdf_upload_and_oversize_rejected(booking, customer, mechanic_user, colleague_user):
    auth_client(mechanic_user).post(f"/api/v1/bookings/{booking.id}/accept/", {}, format="json")
    pdf = SimpleUploadedFile("note.pdf", b"%PDF-1.4 test", content_type="application/pdf")
    sent = auth_client(customer).post(
        f"/api/v1/chat/{booking.id}/",
        {"body": "Invoice copy", "file": pdf},
        format="multipart",
    )
    assert sent.status_code == 201, sent.data
    assert sent.data["message_type"] == "document"

    huge = SimpleUploadedFile(
        "big.pdf",
        b"x" * (10 * 1024 * 1024 + 10),
        content_type="application/pdf",
    )
    rejected = auth_client(customer).post(
        f"/api/v1/chat/{booking.id}/",
        {"file": huge},
        format="multipart",
    )
    assert rejected.status_code == 400

    colleague = auth_client(colleague_user).get(f"/api/v1/chat/{booking.id}/")
    assert colleague.status_code == 403
