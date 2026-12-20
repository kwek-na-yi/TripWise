from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import TripScopedMixin

from . import services
from .models import ChatMessage
from .serializers import ChatMessageSerializer, ChatPostSerializer

PAGE = 50


class MessagesView(TripScopedMixin, APIView):
    """GET ?after=<id> (new messages, for polling) or ?before=<id> (history)."""

    def get(self, request, trip_id):
        qs = ChatMessage.objects.filter(trip=self.trip).select_related("author__profile")
        after, before = request.query_params.get("after"), request.query_params.get("before")
        if after and after.isdigit():
            rows = list(qs.filter(id__gt=int(after)).order_by("id")[:PAGE])
            has_more = False
        else:
            if before and before.isdigit():
                qs = qs.filter(id__lt=int(before))
            rows = list(qs.order_by("-id")[: PAGE + 1])
            has_more = len(rows) > PAGE
            rows = list(reversed(rows[:PAGE]))
        return Response({"results": ChatMessageSerializer(rows, many=True).data, "has_more": has_more, "unread": services.unread_count(self.trip, request.user)})

    def post(self, request, trip_id):
        s = ChatPostSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        msg = services.post_message(self.trip, self.membership, request.user, s.validated_data["body"], s.validated_data["kind"])
        return Response(ChatMessageSerializer(msg).data, status=status.HTTP_201_CREATED)


class MessageDetailView(TripScopedMixin, APIView):
    def _get(self, pk):
        return get_object_or_404(ChatMessage, pk=pk, trip=self.trip)

    def patch(self, request, trip_id, pk):
        s = ChatPostSerializer(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        if "body" not in s.validated_data:
            raise serializers.ValidationError({"body": ["Write something first."]})
        return Response(ChatMessageSerializer(services.edit_message(self._get(pk), request.user, s.validated_data["body"])).data)

    def delete(self, request, trip_id, pk):
        services.delete_message(self._get(pk), request.user, self.membership)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReadView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        last_id = serializers.IntegerField(min_value=0)

    def get(self, request, trip_id):
        """Cheap unread count for the navigation badge."""
        return Response({"unread": services.unread_count(self.trip, request.user)})

    def post(self, request, trip_id):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        services.mark_read(self.trip, request.user, s.validated_data["last_id"])
        return Response({"unread": services.unread_count(self.trip, request.user)})
