from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Notification
from .serializers import NotificationSerializer
from .services import deadline_reminders

PAGE = 30


def _own(request):
    return Notification.objects.filter(user=request.user)


class NotificationListView(APIView):
    """GET ?unread=1&trip=<id>&kind=<KIND>&before=<id>  (newest first, cursor-paginated)."""

    def get(self, request):
        deadline_reminders(user=request.user)
        qs = _own(request).select_related("trip", "actor__profile")
        p = request.query_params
        if p.get("unread") in ("1", "true"):
            qs = qs.filter(is_read=False)
        if (t := p.get("trip")) and t.isdigit():
            qs = qs.filter(trip_id=int(t))
        if kind := p.get("kind"):
            qs = qs.filter(kind__in=[k for k in kind.split(",") if k in Notification.Kind.values])
        if (b := p.get("before")) and b.isdigit():
            qs = qs.filter(id__lt=int(b))
        rows = list(qs.order_by("-id")[: PAGE + 1])
        return Response({"results": NotificationSerializer(rows[:PAGE], many=True).data, "has_more": len(rows) > PAGE, "unread": _own(request).filter(is_read=False).count()})


class UnreadCountView(APIView):
    def get(self, request):
        deadline_reminders(user=request.user)
        return Response({"unread": _own(request).filter(is_read=False).count()})


class NotificationDetailView(APIView):
    class In(serializers.Serializer):
        is_read = serializers.BooleanField()

    def patch(self, request, pk):
        n = get_object_or_404(_own(request), pk=pk)
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        n.is_read = s.validated_data["is_read"]
        n.save(update_fields=["is_read"])
        return Response(NotificationSerializer(n).data)

    def delete(self, request, pk):
        get_object_or_404(_own(request), pk=pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MarkAllReadView(APIView):
    class In(serializers.Serializer):
        trip = serializers.IntegerField(required=False, min_value=1)

    def post(self, request):
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        qs = _own(request).filter(is_read=False)
        if "trip" in s.validated_data:
            qs = qs.filter(trip_id=s.validated_data["trip"])
        updated = qs.update(is_read=True)
        return Response({"updated": updated, "unread": _own(request).filter(is_read=False).count()})
