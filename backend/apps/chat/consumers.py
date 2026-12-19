"""WebSocket delivery of chat events.

Protocol (JSON frames):
  client -> {"type": "auth", "token": "<access JWT>"}   (must be the first frame, within 10 s)
  server -> {"type": "ready"}                           (joined the trip's group)
  server -> {"type": "created"|"updated", "message": {...}}
  server -> {"type": "error", "message": "..."} then close

The token travels in a frame rather than the URL so it never lands in access
logs. Sending messages goes through the REST API so validation lives in one
place; this socket is delivery-only.
"""

import asyncio

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.contrib.auth import get_user_model
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken

from apps.core.permissions import get_membership

from .services import group_name

AUTH_TIMEOUT = 10


@database_sync_to_async
def _authorise(token: str, trip_id: int):
    try:
        payload = AccessToken(token)
    except TokenError:
        return None
    user = get_user_model().objects.filter(pk=payload.get("user_id"), is_active=True).first()
    if user is None:
        return None
    return user if get_membership(trip_id, user) is not None else None


class TripChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.trip_id = int(self.scope["url_route"]["kwargs"]["trip_id"])
        self.group = None
        await self.accept()
        self._auth_timer = asyncio.create_task(self._auth_deadline())

    async def _auth_deadline(self):
        await asyncio.sleep(AUTH_TIMEOUT)
        if self.group is None:
            await self.send_json({"type": "error", "message": "Authentication timed out."})
            await self.close(code=4401)

    async def receive_json(self, content, **kwargs):
        if self.group is not None:
            if content.get("type") == "ping":
                await self.send_json({"type": "pong"})
            return
        if content.get("type") != "auth" or not isinstance(content.get("token"), str):
            await self.send_json({"type": "error", "message": "Authenticate first."})
            await self.close(code=4401)
            return
        user = await _authorise(content["token"], self.trip_id)
        if user is None:
            await self.send_json({"type": "error", "message": "Not allowed."})
            await self.close(code=4403)
            return
        self.group = group_name(self.trip_id)
        await self.channel_layer.group_add(self.group, self.channel_name)
        self._auth_timer.cancel()
        await self.send_json({"type": "ready"})

    async def disconnect(self, code):
        timer = getattr(self, "_auth_timer", None)
        if timer:
            timer.cancel()
        if self.group:
            await self.channel_layer.group_discard(self.group, self.channel_name)

    async def chat_event(self, event):
        await self.send_json({"type": event["event"], "message": event["message"]})
