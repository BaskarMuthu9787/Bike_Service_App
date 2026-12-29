import pytest
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator

from config.asgi import application

WS_HEADERS = [(b"origin", b"http://localhost")]


async def _connect(path):
    communicator = WebsocketCommunicator(application, path, headers=WS_HEADERS)
    connected, extra = await communicator.connect()
    return communicator, connected, extra


@pytest.mark.django_db
def test_booking_websocket_connects_and_relays_location():
    async def run():
        communicator, connected, extra = await _connect("/ws/bookings/1/")
        assert connected, extra
        await communicator.send_json_to(
            {"type": "location", "latitude": 13.006, "longitude": 80.257}
        )
        message = await communicator.receive_json_from()
        assert message["type"] == "mechanic.location"
        assert message["booking_id"] == 1
        await communicator.disconnect()

    async_to_sync(run)()


@pytest.mark.django_db
def test_mechanic_location_websocket_connects():
    async def run():
        communicator, connected, extra = await _connect("/ws/mechanics/1/location/")
        assert connected, extra
        await communicator.disconnect()

    async_to_sync(run)()


@pytest.mark.django_db
def test_chat_websocket_connects_and_rejects_anonymous_send():
    async def run():
        communicator, connected, extra = await _connect("/ws/chat/1/")
        assert connected, extra
        await communicator.send_json_to({"body": "hello"})
        message = await communicator.receive_json_from()
        assert message.get("error") == "Unauthorized"
        await communicator.disconnect()

    async_to_sync(run)()
