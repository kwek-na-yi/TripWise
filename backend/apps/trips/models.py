import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.core.models import TimeStampedModel
from apps.core.uploads import cover_upload_path

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8
CODE_TTL = timedelta(minutes=30)
EMAIL_INVITE_TTL = timedelta(days=7)


class Trip(TimeStampedModel):
    class Status(models.TextChoices):
        UPCOMING = "UPCOMING", "Upcoming"
        ONGOING = "ONGOING", "Ongoing"
        COMPLETED = "COMPLETED", "Completed"

    name = models.CharField(max_length=120)
    destination = models.CharField(max_length=160)
    start_date = models.DateField()
    end_date = models.DateField()
    base_currency = models.ForeignKey(
        "currencies.Currency", on_delete=models.PROTECT, related_name="+", default="SGD",
        help_text="Currency for the group budget, balances and settlements.",
    )
    destination_currency = models.ForeignKey("currencies.Currency", on_delete=models.PROTECT, related_name="+", default="SGD")
    budget = models.DecimalField(max_digits=14, decimal_places=2, default=0)
    description = models.TextField(blank=True, max_length=2000)
    cover_image = models.ImageField(upload_to=cover_upload_path, null=True, blank=True)
    # A freely licensed photo of the destination (Wikimedia Commons; see locations/photos.py), shown
    # when no cover has been uploaded. {} when none was found; null checked_at means not looked up yet.
    destination_photo = models.JSONField(default=dict, blank=True)
    destination_photo_checked_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="created_trips")
    members = models.ManyToManyField(settings.AUTH_USER_MODEL, through="TripMembership", related_name="trips")

    class Meta:
        ordering = ["start_date", "id"]
        constraints = [
            models.CheckConstraint(condition=Q(end_date__gte=F("start_date")), name="trip_end_after_start"),
            models.CheckConstraint(condition=Q(budget__gte=0), name="trip_budget_non_negative"),
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def status(self) -> str:
        today = timezone.localdate()
        if today < self.start_date:
            return self.Status.UPCOMING
        if today > self.end_date:
            return self.Status.COMPLETED
        return self.Status.ONGOING

    @property
    def duration_days(self) -> int:
        return (self.end_date - self.start_date).days + 1


class TripMembership(models.Model):
    class Role(models.TextChoices):
        ADMIN = "ADMIN", "Admin"
        CO_ADMIN = "CO_ADMIN", "Co-admin"
        MEMBER = "MEMBER", "Member"

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="trip_memberships")
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.MEMBER)
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["joined_at", "id"]
        constraints = [models.UniqueConstraint(fields=["trip", "user"], name="unique_trip_member")]
        indexes = [models.Index(fields=["user", "trip"])]

    def __str__(self) -> str:
        return f"{self.user} in {self.trip} ({self.role})"

    @property
    def is_manager(self) -> bool:
        return self.role in (self.Role.ADMIN, self.Role.CO_ADMIN)

    @property
    def is_admin(self) -> bool:
        return self.role == self.Role.ADMIN


def generate_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


class TripInvitation(models.Model):
    class Kind(models.TextChoices):
        EMAIL = "EMAIL", "Email"
        CODE = "CODE", "Invitation code"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        ACCEPTED = "ACCEPTED", "Accepted"
        DECLINED = "DECLINED", "Declined"
        REVOKED = "REVOKED", "Revoked"

    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name="invitations")
    kind = models.CharField(max_length=5, choices=Kind.choices)
    email = models.EmailField(blank=True)
    code = models.CharField(max_length=CODE_LENGTH, null=True, blank=True, unique=True)
    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    accepted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    accepted_at = models.DateTimeField(null=True, blank=True)
    use_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["email", "status"]), models.Index(fields=["trip", "kind", "status"])]

    def __str__(self) -> str:
        return f"{self.kind} invite to {self.trip} ({self.status})"

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    @property
    def is_usable(self) -> bool:
        return self.status == self.Status.PENDING and not self.is_expired


class AuditLog(models.Model):
    """Append-only audit history; also powers "recent activity" feeds."""

    trip = models.ForeignKey(Trip, null=True, blank=True, on_delete=models.CASCADE, related_name="audit_logs")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    action = models.CharField(max_length=64)
    target_type = models.CharField(max_length=64, blank=True)
    target_id = models.CharField(max_length=64, blank=True)
    summary = models.CharField(max_length=255, blank=True)
    data = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["trip", "-created_at"])]

    def __str__(self) -> str:
        return f"{self.action}: {self.summary}"
