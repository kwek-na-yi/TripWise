from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import TripScopedMixin

from . import registry
from .context import trip_context
from .interfaces import AIUnavailable
from .models import AIConversation, AIMessage
from .serializers import AIConversationSerializer, AIMessageSerializer, AIPostSerializer


class StatusView(TripScopedMixin, APIView):
    def get(self, request, trip_id):
        return Response(registry.status())


class ContextView(TripScopedMixin, APIView):
    """What a connected assistant would be given: real data, computed by the backend."""

    def get(self, request, trip_id):
        return Response(trip_context(self.trip, request.user))


class ConversationListView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        title = serializers.CharField(max_length=120, required=False, allow_blank=True)

    def qs(self, request):
        return AIConversation.objects.filter(trip=self.trip, user=request.user).annotate(message_count=Count("messages"))

    def get(self, request, trip_id):
        return Response(AIConversationSerializer(self.qs(request), many=True).data)

    def post(self, request, trip_id):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        conv = AIConversation.objects.create(trip=self.trip, user=request.user, title=s.validated_data.get("title", "").strip())
        return Response(AIConversationSerializer(self.qs(request).get(pk=conv.pk)).data, status=status.HTTP_201_CREATED)


class ConversationDetailView(TripScopedMixin, APIView):
    """Conversations are private to their author, even from trip admins."""

    def get_conv(self, request, pk):
        return get_object_or_404(AIConversation, pk=pk, trip=self.trip, user=request.user)

    def get(self, request, trip_id, pk):
        conv = self.get_conv(request, pk)
        return Response({**AIConversationSerializer(conv).data, "messages": AIMessageSerializer(conv.messages.all(), many=True).data})

    def patch(self, request, trip_id, pk):
        conv = self.get_conv(request, pk)
        s = ConversationListView.In(data=request.data)
        s.is_valid(raise_exception=True)
        conv.title = s.validated_data.get("title", "").strip()
        conv.save(update_fields=["title", "updated_at"])
        return Response(AIConversationSerializer(conv).data)

    def delete(self, request, trip_id, pk):
        self.get_conv(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MessageView(TripScopedMixin, APIView):
    def post(self, request, trip_id, pk):
        conv = get_object_or_404(AIConversation, pk=pk, trip=self.trip, user=request.user)
        s = AIPostSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        content, capability = s.validated_data["content"], s.validated_data["capability"]
        msg = AIMessage.objects.create(conversation=conv, role=AIMessage.Role.USER, content=content, capability=capability, status=AIMessage.Status.NOT_SENT)
        reply = None
        try:
            service = registry.get_service("assistant")
            answer = service.reply(conv, content, trip_context(self.trip, request.user))
        except AIUnavailable:
            pass  # stored only: we never fabricate an answer
        else:  # pragma: no cover - no provider exists yet
            msg.status = AIMessage.Status.COMPLETE
            msg.save(update_fields=["status"])
            reply = AIMessage.objects.create(conversation=conv, role=AIMessage.Role.ASSISTANT, content=answer.content, provider=answer.provider, capability=capability, status=AIMessage.Status.COMPLETE)
        if not conv.title:
            conv.title = content[:60] + ("…" if len(content) > 60 else "")
        conv.updated_at = timezone.now()
        conv.save(update_fields=["title", "updated_at"])
        return Response({"message": AIMessageSerializer(msg).data, "reply": AIMessageSerializer(reply).data if reply else None, "assistant": registry.status()}, status=status.HTTP_201_CREATED)
