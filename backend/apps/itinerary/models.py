from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStampedModel


class ItineraryDay(models.Model):
    """One calendar day of the trip. Created automatically for every trip date."""

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="itinerary_days")
    date = models.DateField()
    title = models.CharField(max_length=120, blank=True)
    notes = models.TextField(blank=True, max_length=2000)
    day_start = models.TimeField(default="09:00", help_text="When the group usually heads out; used by auto-schedule.")

    class Meta:
        ordering = ["date"]
        constraints = [models.UniqueConstraint(fields=["trip", "date"], name="itinerary_day_unique")]

    def __str__(self) -> str:
        return f"{self.trip_id} {self.date}"


class ItineraryStop(TimeStampedModel):
    class Kind(models.TextChoices):
        ACTIVITY = "ACTIVITY", "Activity"
        MEAL = "MEAL", "Meal"
        TRANSPORT = "TRANSPORT", "Getting around"
        REST = "REST", "Rest / free time"
        STAY = "STAY", "Check-in / stay"

    day = models.ForeignKey(ItineraryDay, on_delete=models.CASCADE, related_name="stops")
    position = models.PositiveIntegerField(default=0)
    title = models.CharField(max_length=160)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.ACTIVITY)
    location = models.ForeignKey("locations.SavedLocation", null=True, blank=True, on_delete=models.SET_NULL, related_name="itinerary_stops")
    start_time = models.TimeField(null=True, blank=True)
    starts_next_day = models.BooleanField(
        default=False,
        help_text="Starts after midnight, on the calendar day after this itinerary day (e.g. a 12:30 AM supper on Day 1's night).",
    )
    duration_minutes = models.PositiveIntegerField(default=60, validators=[MaxValueValidator(3 * 24 * 60)])
    travel_minutes = models.PositiveIntegerField(
        null=True, blank=True, validators=[MaxValueValidator(24 * 60)],
        help_text="Travel time from the previous stop, as entered by a member. Never estimated by the app.",
    )
    travel_mode = models.CharField(max_length=20, blank=True)
    estimated_cost = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)],
        help_text="Member-entered estimate per person (tickets, a meal...). Never filled in by the app or the AI.",
    )
    estimated_cost_currency = models.CharField(max_length=3, blank=True)
    is_locked = models.BooleanField(default=False, help_text="Locked stops keep their time and position during auto-scheduling.")
    visited = models.BooleanField(default=False)
    notes = models.TextField(blank=True, max_length=2000)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["day__date", "position", "id"]
        indexes = [models.Index(fields=["day", "position"])]
        constraints = [models.CheckConstraint(condition=Q(duration_minutes__gt=0), name="stop_duration_positive")]

    def __str__(self) -> str:
        return self.title
