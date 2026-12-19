from django.conf import settings
from django.db import models


class AIConversation(models.Model):
    """A member's private thread with the (future) trip assistant."""

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="ai_conversations")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="ai_conversations")
    title = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        indexes = [models.Index(fields=["trip", "user", "-updated_at"])]

    def __str__(self) -> str:
        return self.title or f"Conversation {self.pk}"


class AIMessage(models.Model):
    class Role(models.TextChoices):
        USER = "USER", "User"
        ASSISTANT = "ASSISTANT", "Assistant"

    class Status(models.TextChoices):
        # Stored, but no model was asked: the assistant is not connected.
        NOT_SENT = "NOT_SENT", "Not sent (assistant not connected)"
        PENDING = "PENDING", "Waiting for assistant"
        COMPLETE = "COMPLETE", "Complete"
        FAILED = "FAILED", "Failed"

    conversation = models.ForeignKey(AIConversation, on_delete=models.CASCADE, related_name="messages")
    role = models.CharField(max_length=10, choices=Role.choices)
    content = models.TextField(max_length=4000)
    status = models.CharField(max_length=10, choices=Status.choices)
    capability = models.CharField(max_length=24, blank=True, help_text="Which service the message was meant for, e.g. expenses or itinerary.")
    provider = models.CharField(max_length=40, blank=True, help_text="Provider that produced an assistant message. Empty for user messages.")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
