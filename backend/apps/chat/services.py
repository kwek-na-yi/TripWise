from __future__ import annotations

import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from apps.core.exceptions import BusinessRuleError
from apps.notifications.models import Notification
from apps.notifications.services import notify, trip_members

from .models import ChatMessage, ChatReadState

log = logging.getLogger(__name__)


def group_name(trip_id: int) -> str:
    return f"trip_chat_{trip_id}"


def broadcast(trip_id: int, event: str, message: ChatMessage) -> None:
    """Push to connected WebSocket clients after the transaction commits.

    Failures never break the request: clients fall back to polling.
    """
    from .serializers import ChatMessageSerializer

    payload = {"type": "chat.event", "event": event, "message": ChatMessageSerializer(message).data}

    def send():
        layer = get_channel_layer()
        if layer is None:
            return
        try:
            async_to_sync(layer.group_send)(group_name(trip_id), _jsonable(payload))
        except Exception:  # pragma: no cover - transport errors are non-fatal
            log.warning("chat broadcast failed", exc_info=True)

    transaction.on_commit(send)


def _jsonable(data):
    import json

    from rest_framework.utils.encoders import JSONEncoder

    return json.loads(json.dumps(data, cls=JSONEncoder))


@transaction.atomic
def post_message(trip, membership, author, body: str, kind: str) -> ChatMessage:
    if kind == ChatMessage.Kind.ANNOUNCEMENT and not membership.is_manager:
        raise PermissionDenied("Only trip admins and co-admins can post announcements.")
    msg = ChatMessage.objects.create(trip=trip, author=author, body=body.strip(), kind=kind)
    ChatReadState.objects.update_or_create(trip=trip, user=author, defaults={"last_read_id": msg.id})
    if kind == ChatMessage.Kind.ANNOUNCEMENT:
        notify(trip_members(trip, exclude=author), Notification.Kind.ANNOUNCEMENT, f"Announcement in {trip.name}", body=body[:300], trip=trip, link=f"/trips/{trip.id}/chat", actor=author)
    broadcast(trip.id, "created", msg)
    return msg


@transaction.atomic
def edit_message(msg: ChatMessage, user, body: str) -> ChatMessage:
    if msg.author_id != user.id:
        raise PermissionDenied("You can only edit your own messages.")
    if msg.deleted_at:
        raise BusinessRuleError("This message was deleted.")
    msg.body = body.strip()
    msg.edited_at = timezone.now()
    msg.save(update_fields=["body", "edited_at"])
    broadcast(msg.trip_id, "updated", msg)
    return msg


@transaction.atomic
def delete_message(msg: ChatMessage, user, membership) -> ChatMessage:
    if msg.author_id != user.id and not membership.is_manager:
        raise PermissionDenied("You can only delete your own messages.")
    if not msg.deleted_at:
        msg.deleted_at = timezone.now()
        msg.save(update_fields=["deleted_at"])
        broadcast(msg.trip_id, "updated", msg)
    return msg


def mark_read(trip, user, last_id: int) -> int:
    state, _ = ChatReadState.objects.get_or_create(trip=trip, user=user)
    if last_id > state.last_read_id:
        state.last_read_id = last_id
        state.save(update_fields=["last_read_id"])
    return state.last_read_id


def unread_count(trip, user) -> int:
    state = ChatReadState.objects.filter(trip=trip, user=user).first()
    last = state.last_read_id if state else 0
    return ChatMessage.objects.filter(trip=trip, id__gt=last, deleted_at__isnull=True).exclude(author=user).count()
