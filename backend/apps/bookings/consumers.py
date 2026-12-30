from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from apps.core.ws_auth import SUBPROTOCOL

from .live_access import can_follow_mechanic, live_access


class BookingConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.booking_id = self.scope["url_route"]["kwargs"]["booking_id"]
        allowed, self.can_send_location = await database_sync_to_async(live_access)(
            self.scope["user"], self.booking_id
        )
        if not allowed:
            await self.close()
            return
        self.group_name = f"booking_{self.booking_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept(SUBPROTOCOL)

    async def disconnect(self, close_code):
        if not hasattr(self, "group_name"):
            return
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def booking_update(self, event):
        await self.send_json(event["data"])

    async def receive_json(self, content, **kwargs):
        # Mechanic location ping during active job
        if content.get("type") == "location" and self.can_send_location:
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "booking_update",
                    "data": {
                        "type": "mechanic.location",
                        "booking_id": self.booking_id,
                        "latitude": content.get("latitude"),
                        "longitude": content.get("longitude"),
                    },
                },
            )


class MechanicLocationConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.mechanic_id = self.scope["url_route"]["kwargs"]["mechanic_id"]
        if not await database_sync_to_async(can_follow_mechanic)(
            self.scope["user"], self.mechanic_id
        ):
            await self.close()
            return
        self.group_name = f"mechanic_loc_{self.mechanic_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept(SUBPROTOCOL)

    async def disconnect(self, close_code):
        if not hasattr(self, "group_name"):
            return
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def location_update(self, event):
        await self.send_json(event["data"])
