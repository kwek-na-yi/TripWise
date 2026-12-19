from django.urls import path

from .consumers import TripChatConsumer

websocket_urlpatterns = [
    path("ws/trips/<int:trip_id>/chat/", TripChatConsumer.as_asgi()),
]
