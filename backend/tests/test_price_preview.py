from decimal import Decimal
from unittest.mock import patch

import pytest

from apps.bookings.logistics import preview_booking_price
from apps.bookings.models import Booking
from apps.payments.services import PaymentService
from conftest import auth_client, create_pickup_booking


@pytest.mark.django_db
def test_pickup_price_preview_returns_fee_and_advance(
    customer, mechanic, mock_road_route
):
    res = auth_client(customer).get(
        "/api/v1/bookings/price-preview/",
        {
            "mechanic_id": mechanic.id,
            "lat": "13.006000",
            "lng": "80.257000",
            "service_mode": "pickup",
        },
    )
    assert res.status_code == 200, res.data
    assert res.data["distance_source"] == "road"
    assert res.data["fee_estimated"] is False
    assert Decimal(res.data["pickup_distance_km"]) == Decimal("5.00")
    assert Decimal(res.data["pickup_fee"]) == Decimal("20.00")
    assert Decimal(res.data["advance_amount"]) >= Decimal("50.00")


@pytest.mark.django_db
def test_workshop_visit_preview_has_advance_only(customer, mechanic):
    res = auth_client(customer).get(
        "/api/v1/bookings/price-preview/",
        {
            "mechanic_id": mechanic.id,
            "lat": "13.006000",
            "lng": "80.257000",
            "service_mode": "workshop_visit",
        },
    )
    assert res.status_code == 200, res.data
    assert Decimal(res.data["pickup_fee"]) == Decimal("0.00")
    assert Decimal(res.data["pickup_distance_km"]) == Decimal("0.00")
    assert Decimal(res.data["advance_amount"]) == Decimal("60.00")


@pytest.mark.django_db
def test_preview_marks_straight_line_fee_as_estimated(mechanic):
    with patch("apps.bookings.logistics.driving_route") as mock_route:
        mock_route.return_value = {"found": False, "distance_km": None}
        preview = preview_booking_price(
            mechanic=mechanic,
            latitude=13.050000,
            longitude=80.280000,
            service_mode=Booking.ServiceMode.PICKUP,
        )
    assert preview["distance_source"] == "straight"
    assert preview["fee_estimated"] is True
    assert Decimal(preview["pickup_fee"]) > 0


@pytest.mark.django_db
def test_preview_advance_matches_created_pickup_booking(
    api_client, customer, bike, mechanic, mechanic_user, mock_road_route
):
    preview = auth_client(customer).get(
        "/api/v1/bookings/price-preview/",
        {
            "mechanic_id": mechanic.id,
            "lat": "13.006000",
            "lng": "80.257000",
            "service_mode": "pickup",
        },
    )
    booking = create_pickup_booking(api_client, customer, bike, mechanic)
    booking.refresh_from_db()
    assert str(booking.pickup_fee) == preview.data["pickup_fee"]
    assert str(PaymentService.compute_amount(booking, "advance")) == preview.data["advance_amount"]


@pytest.mark.django_db
def test_preview_requires_mechanic_and_coordinates(customer):
    res = auth_client(customer).get("/api/v1/bookings/price-preview/")
    assert res.status_code == 400
