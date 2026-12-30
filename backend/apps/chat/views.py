import logging
import mimetypes

from asgiref.sync import async_to_sync
from botocore.exceptions import BotoCoreError, ClientError, EndpointConnectionError
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.layers import get_channel_layer
from django.contrib.auth import get_user_model
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import permissions, serializers, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bookings.live_access import is_party
from apps.bookings.models import Booking
from apps.core.ws_auth import SUBPROTOCOL

from .alerts import alert_other_side, mark_chat_seen
from .media_limits import validate_chat_attachment
from .models import ChatMessage, ChatRoom

User = get_user_model()
logger = logging.getLogger(__name__)

PAGE_SIZE = 200


class ChatMessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.full_name", read_only=True)
    attachment_url = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = (
            "id",
            "sender",
            "sender_name",
            "body",
            "message_type",
            "mime_type",
            "original_filename",
            "file_size",
            "attachment",
            "attachment_url",
            "is_read",
            "created_at",
        )
        read_only_fields = ("id", "sender", "is_read", "created_at", "attachment", "attachment_url")

    def get_attachment_url(self, obj):
        if not obj.attachment:
            return None
        request = self.context.get("request")
        booking_id = obj.room.booking_id
        if request:
            return request.build_absolute_uri(
                f"/api/v1/chat/{booking_id}/messages/{obj.id}/download/"
            )
        return f"/api/v1/chat/{booking_id}/messages/{obj.id}/download/"


def _can_chat(user, booking_id: int) -> bool:
    if not user.is_authenticated:
        return False
    booking = Booking.active.select_related("mechanic").filter(pk=booking_id).first()
    return bool(booking and is_party(user, booking))


def _broadcast_chat_message(booking_id: int, data: dict) -> None:
    channel_layer = get_channel_layer()
    if channel_layer:
        async_to_sync(channel_layer.group_send)(
            f"chat_{booking_id}",
            {"type": "chat_message", "data": data},
        )


class ChatHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request, booking_id):
        booking = get_object_or_404(Booking.active, pk=booking_id)
        if not is_party(request.user, booking):
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        room, _ = ChatRoom.objects.get_or_create(booking=booking)
        messages = room.messages.select_related("sender", "room").order_by("-id")
        before = request.query_params.get("before", "")
        if before.isdecimal():
            messages = messages.filter(pk__lt=int(before))
        else:
            mark_chat_seen(request.user, booking)
        # The newest page, oldest message first.
        messages = reversed(messages[:PAGE_SIZE])
        return Response(ChatMessageSerializer(messages, many=True, context={"request": request}).data)

    def post(self, request, booking_id):
        booking = get_object_or_404(Booking.active, pk=booking_id)
        if not is_party(request.user, booking):
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        room, _ = ChatRoom.objects.get_or_create(booking=booking)
        body = (request.data.get("body") or "").strip()
        uploaded = request.FILES.get("file")
        if not body and not uploaded:
            return Response(
                {"detail": "Enter a message or attach a file."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        msg_type = ChatMessage.MessageType.TEXT
        mime_type = ""
        original_name = ""
        file_size = None
        if uploaded:
            try:
                kind = validate_chat_attachment(uploaded)
            except ValueError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
            msg_type = kind
            mime_type = (uploaded.content_type or "")[:120]
            original_name = (uploaded.name or "file")[:255]
            file_size = uploaded.size or 0
        msg = ChatMessage(
            room=room,
            sender=request.user,
            body=body,
            message_type=msg_type,
            mime_type=mime_type,
            original_filename=original_name,
            file_size=file_size,
        )
        msg._upload_booking_id = booking_id
        try:
            if uploaded:
                msg.attachment = uploaded
            msg.save()
        except (EndpointConnectionError, ClientError, BotoCoreError, OSError) as exc:
            logger.exception("Chat attachment save failed for booking %s: %s", booking_id, exc)
            return Response(
                {
                    "detail": (
                        "Could not save file to storage. "
                        "If MinIO is off, use S3_FALLBACK_TO_LOCAL=true or start MinIO on port 9000."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        alert_other_side(booking, msg)
        data = ChatMessageSerializer(msg, context={"request": request}).data
        _broadcast_chat_message(booking_id, data)
        return Response(data, status=status.HTTP_201_CREATED)


class ChatAttachmentDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, booking_id, message_id):
        booking = get_object_or_404(Booking.active, pk=booking_id)
        if not is_party(request.user, booking):
            return Response({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        msg = ChatMessage.objects.filter(
            room__booking_id=booking_id,
            pk=message_id,
        ).first()
        if not msg or not msg.attachment:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)
        name = msg.original_filename or msg.attachment.name.split("/")[-1]
        content_type = msg.mime_type or mimetypes.guess_type(name)[0] or "application/octet-stream"
        as_attachment = request.query_params.get("download") == "1"
        response = FileResponse(
            msg.attachment.open("rb"),
            content_type=content_type,
            as_attachment=as_attachment,
            filename=name,
        )
        if not as_attachment:
            response["Content-Disposition"] = f'inline; filename="{name}"'
        return response


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.booking_id = self.scope["url_route"]["kwargs"]["booking_id"]
        if not await database_sync_to_async(_can_chat)(self.scope["user"], self.booking_id):
            await self.close()
            return
        self.group_name = f"chat_{self.booking_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept(SUBPROTOCOL)

    async def disconnect(self, close_code):
        if not hasattr(self, "group_name"):
            return
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        msg = await database_sync_to_async(self._save_message)(
            self.scope["user"], content.get("body", "")
        )
        if msg:
            await self.channel_layer.group_send(
                self.group_name,
                {"type": "chat_message", "data": msg},
            )

    def _save_message(self, user, body):
        body = (body or "").strip()
        if not body:
            return None
        room, _ = ChatRoom.objects.get_or_create(booking_id=self.booking_id)
        msg = ChatMessage.objects.create(
            room=room,
            sender=user,
            body=body,
            message_type=ChatMessage.MessageType.TEXT,
        )
        alert_other_side(room.booking, msg)
        return ChatMessageSerializer(msg).data

    async def chat_message(self, event):
        await self.send_json(event["data"])