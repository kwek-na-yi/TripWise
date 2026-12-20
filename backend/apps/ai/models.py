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


class AIUsage(models.Model):
    """One row per AI request (or blocked attempt): the basis for limits and auditing.

    Prompts and responses are not stored here, only counts and outcomes.
    """

    class Status(models.TextChoices):
        PENDING = "PENDING", "In progress"
        OK = "OK", "Completed"
        CACHED = "CACHED", "Served from cache"
        RATE_LIMITED = "RATE_LIMITED", "Rate limited by provider"
        BLOCKED = "BLOCKED", "Blocked by TripWise usage limits"
        ERROR = "ERROR", "Failed"
        INVALID = "INVALID", "Invalid response"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="ai_usage")
    trip = models.ForeignKey("trips.Trip", null=True, blank=True, on_delete=models.SET_NULL, related_name="ai_usage")
    feature = models.CharField(max_length=32)
    model = models.CharField(max_length=60, blank=True)
    status = models.CharField(max_length=14, choices=Status.choices, default=Status.PENDING)
    prompt_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    latency_ms = models.PositiveIntegerField(default=0)
    error_code = models.CharField(max_length=40, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "created_at"]), models.Index(fields=["status", "created_at"])]


class AIResponseCache(models.Model):
    """Validated AI output keyed by a hash of everything that went into the request."""

    key = models.CharField(max_length=64, unique=True)
    feature = models.CharField(max_length=32)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)


class AIDayPlan(models.Model):
    """A suggested day plan: a draft the author reviews and edits before anything is saved.

    Nothing in a draft touches the itinerary until the author applies it, and applying
    only adds the items they accepted, through the normal itinerary service.
    """

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        APPLIED = "APPLIED", "Added to itinerary"
        DISCARDED = "DISCARDED", "Discarded"

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="ai_day_plans")
    day = models.ForeignKey("itinerary.ItineraryDay", on_delete=models.CASCADE, related_name="ai_plans")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="ai_day_plans")
    request = models.TextField(max_length=2000)
    preferences = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    title = models.CharField(max_length=160, blank=True)
    summary = models.TextField(blank=True)
    rationale = models.TextField(blank=True)
    items = models.JSONField(default=list, blank=True)
    previous_items = models.JSONField(default=list, blank=True, help_text="The version before the last AI change, for undo.")
    analysis = models.JSONField(default=dict, blank=True, help_text="Selected board places, what couldn't fit and why, and the feasibility check.")
    version = models.PositiveIntegerField(default=1)
    batch = models.CharField(max_length=16, blank=True, db_index=True, help_text="Set when the draft is one day of a multi-day trip plan.")
    model = models.CharField(max_length=60, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        indexes = [models.Index(fields=["trip", "user", "-updated_at"])]
