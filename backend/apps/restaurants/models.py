from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TimeStampedModel


class Restaurant(TimeStampedModel):
    """Food details layered on a SavedLocation (one-to-one).

    Every descriptive field here is **entered by a trip member**. The app never
    invents ratings, reviews, opening hours or prices; ``verified_*`` fields are
    reserved for a future external provider and stay empty until one is wired up.
    """

    class Status(models.TextChoices):
        IDEA = "IDEA", "Idea"
        SHORTLIST = "SHORTLIST", "Shortlisted"
        BOOKED = "BOOKED", "Booked"
        SKIPPED = "SKIPPED", "Skipped"

    location = models.OneToOneField("locations.SavedLocation", on_delete=models.CASCADE, related_name="restaurant")
    cuisine = models.CharField(max_length=60, blank=True)
    price_level = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(4)], help_text="Member's estimate, 1 ($) – 4 ($$$$).")
    price_note = models.CharField(max_length=120, blank=True, help_text="e.g. 'about NT$300 per person' (member-entered)")
    hours_note = models.CharField(max_length=160, blank=True, help_text="Opening hours as a member noted them; may be out of date.")
    must_try = models.CharField(max_length=300, blank=True)
    dietary = models.CharField(max_length=160, blank=True, help_text="e.g. vegetarian options, halal")
    source_url = models.URLField(blank=True, max_length=500, help_text="Where the member found it (blog, map link…).")
    reservation_needed = models.BooleanField(default=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.IDEA)
    verified_rating = models.DecimalField(max_digits=3, decimal_places=2, null=True, blank=True, help_text="Only set by a verified provider integration.")
    verified_source = models.CharField(max_length=60, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.location.name


class RestaurantVote(models.Model):
    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name="votes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    value = models.SmallIntegerField(choices=[(1, "Up"), (-1, "Down")])
    created_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["restaurant", "user"], name="one_vote_per_member")]


class RestaurantWish(models.Model):
    """A member's personal wishlist entry."""

    restaurant = models.ForeignKey(Restaurant, on_delete=models.CASCADE, related_name="wishes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["restaurant", "user"], name="one_wish_per_member")]
