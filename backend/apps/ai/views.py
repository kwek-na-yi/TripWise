from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import TripScopedMixin

from . import registry
from .context import trip_context
from apps.itinerary.models import ItineraryDay
from apps.itinerary.views import StopSerializer

from .gemini import AIError, AINotConfigured
from .interfaces import AIUnavailable
from .models import AIConversation, AIDayPlan, AIMessage
from .serializers import AIConversationSerializer, AIDayPlanSerializer, AIMessageSerializer, AIPostSerializer
from .services import finance, food, planning, recommendations


class StatusView(TripScopedMixin, APIView):
    def get(self, request, trip_id):
        return Response(registry.status(request.user))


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
        error = None
        try:
            service = registry.get_service("assistant")
            answer = service.reply(conv, content, None)
        except (AIUnavailable, AINotConfigured):
            pass  # stored only: we never fabricate an answer
        except AIError as exc:
            msg.status = AIMessage.Status.FAILED
            msg.save(update_fields=["status"])
            error = {"code": exc.get_codes() if isinstance(exc.get_codes(), str) else exc.default_code, "message": str(exc.detail)}
        else:
            msg.status = AIMessage.Status.COMPLETE
            msg.save(update_fields=["status"])
            reply = AIMessage.objects.create(conversation=conv, role=AIMessage.Role.ASSISTANT, content=answer.content, provider=answer.provider, capability=capability, status=AIMessage.Status.COMPLETE)
            reply.follow_ups = list(answer.citations)
        if not conv.title:
            conv.title = content[:60] + ("…" if len(content) > 60 else "")
        conv.updated_at = timezone.now()
        conv.save(update_fields=["title", "updated_at"])
        return Response(
            {
                "message": AIMessageSerializer(msg).data,
                "reply": {**AIMessageSerializer(reply).data, "follow_ups": reply.follow_ups} if reply else None,
                "error": error,
                "assistant": registry.status(request.user),
            },
            status=status.HTTP_201_CREATED,
        )


# --- Day planner ---------------------------------------------------------------------


class PlanCreateSerializer(serializers.Serializer):
    day = serializers.IntegerField()
    request = serializers.CharField(max_length=1500)
    start_time = serializers.RegexField(r"^\d{2}:\d{2}$", required=False)
    end_time = serializers.RegexField(r"^\d{2}:\d{2}$", required=False)
    pace = serializers.ChoiceField(choices=list(planning.PACES), default="balanced")
    budget = serializers.ChoiceField(choices=list(planning.BUDGETS), default="moderate")
    include_meals = serializers.BooleanField(default=True)
    fresh = serializers.BooleanField(default=False)


class PlanListView(TripScopedMixin, APIView):
    """A member's own AI day-plan drafts for this trip."""

    def get(self, request, trip_id):
        qs = AIDayPlan.objects.filter(trip=self.trip, user=request.user, status=AIDayPlan.Status.DRAFT).select_related("day")
        if request.query_params.get("day"):
            qs = qs.filter(day_id=request.query_params["day"])
        return Response(AIDayPlanSerializer(qs[:10], many=True).data)

    def post(self, request, trip_id):
        s = PlanCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        day = get_object_or_404(ItineraryDay, pk=d["day"], trip=self.trip)
        prefs = {k: d[k] for k in ("start_time", "end_time", "pace", "budget", "include_meals") if k in d}
        plan = planning.create_plan(trip=self.trip, day=day, user=request.user, request_text=d["request"], prefs=prefs, fresh=d["fresh"])
        return Response(AIDayPlanSerializer(plan).data, status=status.HTTP_201_CREATED)


class PlanDetailView(TripScopedMixin, APIView):
    class Edit(serializers.Serializer):
        items = serializers.ListField(child=serializers.DictField(), max_length=planning.MAX_ITEMS + 30)

    def get(self, request, trip_id, pk):
        return Response(AIDayPlanSerializer(planning.get_plan(self.trip, request.user, pk)).data)

    def patch(self, request, trip_id, pk):
        """Save the user's own edits (no AI call)."""
        s = self.Edit(data=request.data)
        s.is_valid(raise_exception=True)
        plan = planning.update_items(planning.get_plan(self.trip, request.user, pk), s.validated_data["items"])
        return Response(AIDayPlanSerializer(plan).data)

    def delete(self, request, trip_id, pk):
        plan = planning.get_plan(self.trip, request.user, pk)
        plan.status = AIDayPlan.Status.DISCARDED
        plan.save(update_fields=["status", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class PlanRefineView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        instruction = serializers.CharField(max_length=800)
        focus = serializers.ListField(child=serializers.CharField(max_length=20), required=False, default=list)
        fresh = serializers.BooleanField(default=False)

    def post(self, request, trip_id, pk):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        plan = planning.refine(planning.get_plan(self.trip, request.user, pk), user=request.user, instruction=s.validated_data["instruction"], focus_refs=s.validated_data["focus"], fresh=s.validated_data["fresh"])
        return Response(AIDayPlanSerializer(plan).data)


class PlanUndoView(TripScopedMixin, APIView):
    def post(self, request, trip_id, pk):
        return Response(AIDayPlanSerializer(planning.undo(planning.get_plan(self.trip, request.user, pk))).data)


class PlanApplyView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        refs = serializers.ListField(child=serializers.CharField(max_length=20), required=False, allow_null=True, default=None)

    def post(self, request, trip_id, pk):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        plan = planning.get_plan(self.trip, request.user, pk)
        stops = planning.apply(plan, user=request.user, refs=s.validated_data["refs"])
        return Response({"added": StopSerializer(stops, many=True).data, "day": plan.day_id})


# --- Ideas: activities, food, budget ---------------------------------------------------


class RecommendView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        kind = serializers.ChoiceField(choices=["activities", "food", "budget"])
        prompt = serializers.CharField(max_length=800, required=False, allow_blank=True, default="")
        fresh = serializers.BooleanField(default=False)

    def post(self, request, trip_id):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        fn = {"activities": recommendations.suggest, "food": food.suggest, "budget": finance.explain}[d["kind"]]
        result = fn(trip=self.trip, user=request.user, prompt_text=d["prompt"], fresh=d["fresh"])
        return Response({"kind": d["kind"], "result": result, "ai_generated": True})
