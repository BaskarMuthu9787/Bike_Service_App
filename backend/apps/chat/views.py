from asgiref.sync import async_to_sync
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.layers import get_channel_layer
from django.contrib.auth import get_user_model
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.models import Booking

from .models import ChatMessage, ChatRoom

User = get_user_model()


class ChatMessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.full_name", read_only=True)

    class Meta:
        model = ChatMessage
        fields = ("id", "sender", "sender_name", "body", "attachment", "is_read", "created_at")
        read_only_fields = ("id", "sender", "is_read", "created_at")


class ChatHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, booking_id):
        booking = Booking.objects.get(pk=booking_id)
        if not _can_access(request.user, booking):
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        room, _ = ChatRoom.objects.get_or_create(booking=booking)
        messages = room.messages.select_related("sender").all()[:200]
        return Response(ChatMessageSerializer(messages, many=True).data)

    def post(self, request, booking_id):
        booking = Booking.objects.get(pk=booking_id)
        if not _can_access(request.user, booking):
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        room, _ = ChatRoom.objects.get_or_create(booking=booking)
        msg = ChatMessage.objects.create(
            room=room,
            sender=request.user,
            body=request.data.get("body", ""),
        )
        channel_layer = get_channel_layer()
        if channel_layer:
            async_to_sync(channel_layer.group_send)(
                f"chat_{booking_id}",
                {
                    "type": "chat_message",
                    "data": ChatMessageSerializer(msg).data,
                },
            )
        return Response(ChatMessageSerializer(msg).data, status=status.HTTP_201_CREATED)


def _can_access(user, booking):
    if user.role == "admin" or user.is_staff:
        return True
    if booking.customer_id == user.id:
        return True
    if booking.mechanic and booking.mechanic.user_id == user.id:
        return True
    return False


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.booking_id = self.scope["url_route"]["kwargs"]["booking_id"]
        self.group_name = f"chat_{self.booking_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        user = self.scope.get("user")
        if not user or not user.is_authenticated:
            await self.send_json({"error": "Unauthorized"})
            return
        from channels.db import database_sync_to_async

        msg = await database_sync_to_async(self._save_message)(user, content.get("body", ""))
        await self.channel_layer.group_send(
            self.group_name,
            {"type": "chat_message", "data": msg},
        )

    def _save_message(self, user, body):
        room, _ = ChatRoom.objects.get_or_create(booking_id=self.booking_id)
        msg = ChatMessage.objects.create(room=room, sender=user, body=body)
        return ChatMessageSerializer(msg).data

    async def chat_message(self, event):
        await self.send_json(event["data"])
