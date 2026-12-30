import pytest
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from rest_framework_simplejwt.tokens import AccessToken

from apps.bookings.models import Booking
from config.asgi import application

WS_HEADERS = [(b"origin", b"http://localhost")]

pytestmark = pytest.mark.django_db(transaction=True)


def socket(path, user=None, token=None):
    token = token or (str(AccessToken.for_user(user)) if user else None)
    return WebsocketCommunicator(
        application, path, headers=WS_HEADERS, subprotocols=["jwt", token] if token else None
    )


def can_connect(path, user=None, token=None) -> bool:
    async def run():
        ws = socket(path, user, token)
        connected, _ = await ws.connect()
        await ws.disconnect()
        return connected

    return async_to_sync(run)()


@pytest.mark.parametrize("kind", ["bookings", "chat"])
def test_live_booking_is_only_for_its_own_people(
    kind, booking, customer, other_customer, mechanic_user, admin_user
):
    path = f"/ws/{kind}/{booking.id}/"
    assert not can_connect(path)
    assert not can_connect(path, token="not-a-token")
    assert not can_connect(path, other_customer)
    assert not can_connect(f"/ws/{kind}/999999/", customer)
    for user in (customer, mechanic_user, admin_user):
        assert can_connect(path, user)


def test_signed_out_account_cannot_connect(booking, customer):
    customer.is_active = False
    customer.save()
    assert not can_connect(f"/ws/bookings/{booking.id}/", customer)


def test_only_the_workshop_can_send_a_position(booking, customer, mechanic_user):
    async def run():
        path = f"/ws/bookings/{booking.id}/"
        watcher, faker = socket(path, customer), socket(path, mechanic_user)
        assert (await watcher.connect())[0] and (await faker.connect())[0]
        position = {"type": "location", "latitude": 13.006, "longitude": 80.257}
        await watcher.send_json_to(position)
        assert await watcher.receive_nothing()
        await faker.send_json_to(position)
        assert (await watcher.receive_json_from())["type"] == "mechanic.location"
        await watcher.disconnect()
        await faker.disconnect()

    async_to_sync(run)()


def test_mechanic_position_needs_a_running_job(booking, customer, other_customer, mechanic_user):
    path = f"/ws/mechanics/{booking.mechanic_id}/location/"
    assert not can_connect(path)
    assert not can_connect(path, customer)  # only requested so far
    Booking.objects.filter(pk=booking.pk).update(status="on_the_way")
    assert can_connect(path, customer)
    assert can_connect(path, mechanic_user)
    assert not can_connect(path, other_customer)


def test_chat_message_reaches_the_other_side(booking, customer, mechanic_user):
    async def run():
        path = f"/ws/chat/{booking.id}/"
        one, two = socket(path, customer), socket(path, mechanic_user)
        assert (await one.connect())[0] and (await two.connect())[0]
        await one.send_json_to({"body": "hello"})
        assert (await two.receive_json_from())["body"] == "hello"
        await one.disconnect()
        await two.disconnect()

    async_to_sync(run)()
