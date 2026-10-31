from django.urls import path

from .views import ChatConsumer

websocket_urlpatterns = [
    path("ws/chat/<int:booking_id>/", ChatConsumer.as_asgi()),
]
