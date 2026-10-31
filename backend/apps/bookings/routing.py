from django.urls import path

from .consumers import BookingConsumer, MechanicLocationConsumer

websocket_urlpatterns = [
    path("ws/bookings/<int:booking_id>/", BookingConsumer.as_asgi()),
    path("ws/mechanics/<int:mechanic_id>/location/", MechanicLocationConsumer.as_asgi()),
]
