from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer

from .models import ChatMessage


class ChatMessageSerializer(serializers.ModelSerializer):
    author = UserSummarySerializer(read_only=True)
    body = serializers.SerializerMethodField()
    is_deleted = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = ["id", "kind", "body", "author", "created_at", "edited_at", "is_deleted"]

    def get_body(self, obj):
        return "" if obj.deleted_at else obj.body

    def get_is_deleted(self, obj):
        return obj.deleted_at is not None


class ChatPostSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=4000, trim_whitespace=True)
    kind = serializers.ChoiceField(choices=ChatMessage.Kind.choices, default=ChatMessage.Kind.MESSAGE)

    def validate_body(self, value):
        if not value.strip():
            raise serializers.ValidationError("Write something first.")
        return value
