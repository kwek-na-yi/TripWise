from rest_framework import serializers

from .models import AIConversation, AIMessage
from .registry import CAPABILITIES


class AIMessageSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = AIMessage
        fields = ["id", "role", "content", "status", "status_label", "capability", "provider", "created_at"]


class AIConversationSerializer(serializers.ModelSerializer):
    message_count = serializers.IntegerField(read_only=True, default=0)
    last_message = serializers.SerializerMethodField()

    class Meta:
        model = AIConversation
        fields = ["id", "title", "created_at", "updated_at", "message_count", "last_message"]
        read_only_fields = ["created_at", "updated_at"]

    def get_last_message(self, obj):
        last = obj.messages.order_by("-id").first()
        return last.content[:120] if last else ""


class AIPostSerializer(serializers.Serializer):
    content = serializers.CharField(max_length=4000)
    capability = serializers.ChoiceField(choices=[c.key for c in CAPABILITIES], default="assistant")

    def validate_content(self, value):
        if not value.strip():
            raise serializers.ValidationError("Write something first.")
        return value.strip()
