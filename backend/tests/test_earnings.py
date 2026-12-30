"""The workshop's Earnings figure must equal the money it received and kept."""

from decimal import Decimal
from importlib import import_module

import pytest
from django.apps import apps as django_apps

from apps.mechanics.models import MechanicProfile
from apps.payments.models import RefundRequest
from conftest import (
    accept_pickup_booking,
    auth_client,
    create_pickup_booking,
    pay_pickup_job,
)
from test_launch_problems import cancel, pay

pytestmark = pytest.mark.django_db


@pytest.fixture
def accepted(api_client, customer, bike, mechanic, mechanic_user, mock_road_route):
    return accept_pickup_booking(
        mechanic_user, create_pickup_booking(api_client, customer, bike, mechanic)
    )


def earnings(mechanic):
    return MechanicProfile.objects.get(pk=mechanic.pk).total_earnings


def test_advance_counts_once_when_the_job_is_paid(accepted, customer, mechanic, mechanic_user):
    pay(customer, mechanic_user, accepted, "advance")
    assert earnings(mechanic) == 0  # may still have to be refunded
    booking = pay_pickup_job(accepted, customer, mechanic_user)
    assert booking.advance_paid == booking.total_amount == earnings(mechanic)


def test_refund_after_payment_lowers_earnings(accepted, customer, mechanic, mechanic_user, admin_user):
    booking = pay_pickup_job(accepted, customer, mechanic_user)
    payment = booking.payments.get()
    res = auth_client(admin_user).post(
        f"/api/v1/payments/{payment.id}/refund/", {"amount": "100.00"}, format="json"
    )
    assert res.status_code == 200, res.data
    payment.refresh_from_db()
    assert earnings(mechanic) == booking.total_amount - payment.refund_amount


def test_customer_cancel_earns_only_the_fee(accepted, customer, mechanic, mechanic_user, settings):
    settings.BOOKING_CANCELLATION_FEE = 20
    pay(customer, mechanic_user, accepted, "advance")
    cancel(customer, accepted)
    assert earnings(mechanic) == 20  # the rest is promised back
    refund = RefundRequest.objects.get(booking=accepted)
    auth_client(mechanic_user).post(f"/api/v1/payments/refunds/{refund.id}/sent/")
    auth_client(customer).post(f"/api/v1/payments/refunds/{refund.id}/received/")
    assert earnings(mechanic) == 20


def test_fee_paid_after_cancelling_is_earned(accepted, customer, mechanic, mechanic_user):
    pay(customer, mechanic_user, accepted, "advance")
    cancel(customer, accepted)
    pay(customer, mechanic_user, accepted, "final")
    assert earnings(mechanic) == 99


def test_workshop_cancel_earns_nothing(accepted, customer, mechanic, mechanic_user):
    pay(customer, mechanic_user, accepted, "advance")
    cancel(mechanic_user, accepted)
    assert earnings(mechanic) == 0


def test_migration_adds_only_the_missing_advances(accepted, customer, mechanic, mechanic_user):
    pay(customer, mechanic_user, accepted, "advance")
    booking = pay_pickup_job(accepted, customer, mechanic_user)
    advance = booking.payments.get(purpose="advance").amount
    type(booking).objects.update(workshop_earned=0)
    MechanicProfile.objects.filter(pk=mechanic.pk).update(
        total_earnings=booking.total_amount - advance + Decimal("500")  # 500 from elsewhere
    )
    import_module("apps.payments.migrations.0005_count_advances").count_advances(django_apps, None)
    assert earnings(mechanic) == booking.total_amount + 500
    booking.refresh_from_db()
    assert booking.workshop_earned == booking.total_amount
