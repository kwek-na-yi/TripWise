from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer

from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    actor = UserSummarySerializer(read_only=True)
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    trip = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = ["id", "kind", "kind_label", "title", "body", "link", "is_read", "created_at", "trip", "actor"]

    def get_trip(self, obj):
        return {"id": obj.trip_id, "name": obj.trip.name} if obj.trip_id else None
