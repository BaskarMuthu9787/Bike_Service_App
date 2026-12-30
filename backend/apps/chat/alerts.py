"""In-app alerts for chat messages: one unread alert per booking, not one per message."""

from django.utils import timezone

from apps.notifications.models import Notification
from apps.notifications.services import notify_user

EVENT = "chat_message"
KIND_TEXT = {
    "image": "sent a photo",
    "video": "sent a video",
    "audio": "sent a voice message",
    "document": "sent a document",
}


def _unread(user, booking):
    return Notification.objects.filter(
        user=user, is_read=False, data__event=EVENT, data__booking_id=booking.id
    )


def alert_other_side(booking, message) -> None:
    sender = message.sender
    people = [booking.customer]
    if booking.mechanic_id:
        people.append(booking.mechanic.user)
    name = sender.full_name or "Chennai BikeCare"
    if message.body:
        text = message.body if len(message.body) <= 100 else f"{message.body[:100]}…"
        body = f"{name}: {text}"
    else:
        body = f"{name} {KIND_TEXT.get(message.message_type, 'sent a file')}"
    now = timezone.now()
    for person in people:
        if person.id == sender.id:
            continue
        if _unread(person, booking).update(body=body, created_at=now, sent_at=now):
            continue
        notify_user(
            person,
            title=f"New message · {booking.booking_number}",
            body=body,
            data={
                "booking_id": booking.id,
                "booking_number": booking.booking_number,
                "event": EVENT,
                "screen": "booking",
            },
        )


def mark_chat_seen(user, booking) -> None:
    _unread(user, booking).update(is_read=True)
