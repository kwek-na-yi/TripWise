from django.conf import settings
from django.db import models


class ChatMessage(models.Model):
    class Kind(models.TextChoices):
        MESSAGE = "MESSAGE", "Message"
        ANNOUNCEMENT = "ANNOUNCEMENT", "Announcement"

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="chat_messages")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.MESSAGE)
    body = models.TextField(max_length=4000)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    edited_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["id"]
        indexes = [models.Index(fields=["trip", "id"])]

    def __str__(self) -> str:
        return f"{self.trip_id}#{self.id}"


class ChatReadState(models.Model):
    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="+")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    last_read_id = models.PositiveBigIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["trip", "user"], name="chat_read_state_unique")]
