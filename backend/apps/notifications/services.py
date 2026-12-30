import logging

from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import Notification

logger = logging.getLogger(__name__)


def notify_user(user, title: str, body: str, data=None, channels=None):
    channels = channels or [Notification.Channel.IN_APP]
    data = data or {}
    notifications = []
    for channel in channels:
        n = Notification.objects.create(
            user=user,
            title=title,
            body=body,
            channel=channel,
            data=data,
            sent_at=timezone.now(),
        )
        notifications.append(n)
        if channel == Notification.Channel.EMAIL and user.email:
            send_notification_email.delay(user.email, title, body)
        if channel == Notification.Channel.PUSH and user.fcm_token:
            send_fcm_push.delay(user.fcm_token, title, body, data)
        if channel in (Notification.Channel.SMS, Notification.Channel.WHATSAPP) and user.phone:
            send_sms_stub.delay(user.phone, body)
    return notifications


def notify_admins(title: str, body: str, data=None):
    from django.contrib.auth import get_user_model
    from django.db.models import Q

    admins = get_user_model().active.filter(is_active=True).filter(
        Q(role="admin") | Q(is_staff=True)
    )
    for admin in admins:
        notify_user(admin, title=title, body=body, data=data)


@shared_task
def send_notification_email(email, title, body):
    send_mail(title, body, settings.DEFAULT_FROM_EMAIL, [email], fail_silently=True)


@shared_task
def send_fcm_push(token, title, body, data=None):
    if not settings.FCM_SERVER_KEY:
        logger.info("FCM stub: %s — %s", title, body)
        return
    # Production: call FCM HTTP v1 API
    logger.info("FCM push to %s: %s", token[:12], title)


@shared_task
def send_sms_stub(phone, body):
    logger.info("SMS/WhatsApp stub to %s: %s", phone, body)
