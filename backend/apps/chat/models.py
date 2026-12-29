import uuid

from django.conf import settings
from django.db import models

from apps.core.models import TimeStampedModel


def chat_attachment_upload_to(instance: "ChatMessage", filename: str) -> str:
    booking_id = getattr(instance, "_upload_booking_id", None)
    if not booking_id and instance.room_id:
        booking_id = (
            ChatRoom.objects.filter(pk=instance.room_id).values_list("booking_id", flat=True).first()
        )
    booking_id = booking_id or "unknown"
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
    safe_name = (filename.rsplit(".", 1)[0] if "." in filename else "file")[:80]
    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in safe_name)
    return f"chat/{booking_id}/{uuid.uuid4().hex}_{safe_name}.{ext}"


class ChatRoom(TimeStampedModel):
    booking = models.OneToOneField("bookings.Booking", on_delete=models.CASCADE, related_name="chat_room")
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"Chat for {self.booking.booking_number}"


class ChatMessage(models.Model):
    class MessageType(models.TextChoices):
        TEXT = "text", "Text"
        IMAGE = "image", "Image"
        VIDEO = "video", "Video"
        AUDIO = "audio", "Audio"
        DOCUMENT = "document", "Document"

    room = models.ForeignKey(ChatRoom, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    body = models.TextField(blank=True)
    message_type = models.CharField(
        max_length=20,
        choices=MessageType.choices,
        default=MessageType.TEXT,
        db_index=True,
    )
    attachment = models.FileField(upload_to=chat_attachment_upload_to, null=True, blank=True)
    mime_type = models.CharField(max_length=120, blank=True)
    original_filename = models.CharField(max_length=255, blank=True)
    file_size = models.PositiveIntegerField(null=True, blank=True)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["created_at"]
