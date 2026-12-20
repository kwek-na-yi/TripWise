from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import TimeStampedModel


class SavedLocation(TimeStampedModel):
    """A place saved to a trip: attraction, restaurant, shop, hotel, etc.

    Restaurants extend this via ``restaurants.Restaurant`` (one-to-one), and
    itinerary stops and expenses reference it, so the trip map can show
    every place from a single table.
    """

    class Category(models.TextChoices):
        ATTRACTION = "ATTRACTION", "Tourist attraction"
        RESTAURANT = "RESTAURANT", "Restaurant"
        CAFE = "CAFE", "Cafe"
        NIGHT_MARKET = "NIGHT_MARKET", "Night market"
        SHOPPING = "SHOPPING", "Shopping"
        ENTERTAINMENT = "ENTERTAINMENT", "Entertainment"
        ACCOMMODATION = "ACCOMMODATION", "Accommodation"
        TRANSPORT = "TRANSPORT", "Transport hub"
        OTHER = "OTHER", "Other"

    class DataSource(models.TextChoices):
        USER = "USER", "Entered by a trip member"
        EXTERNAL = "EXTERNAL", "Verified external provider"

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="locations")
    name = models.CharField(max_length=160)
    address = models.CharField(max_length=300, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True, validators=[MinValueValidator(Decimal("-90")), MaxValueValidator(Decimal("90"))])
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True, validators=[MinValueValidator(Decimal("-180")), MaxValueValidator(Decimal("180"))])
    category = models.CharField(max_length=16, choices=Category.choices, default=Category.ATTRACTION)
    description = models.TextField(blank=True, max_length=2000)
    notes = models.TextField(blank=True, max_length=2000)
    estimated_duration_minutes = models.PositiveIntegerField(null=True, blank=True)
    preferred_visit_time = models.TimeField(null=True, blank=True)
    external_place_id = models.CharField(max_length=255, blank=True)
    class CoordinateSource(models.TextChoices):
        SEARCH = "SEARCH", "From place search"
        PIN = "PIN", "Pinned on the map"
        MANUAL = "MANUAL", "Typed in"

    data_source = models.CharField(max_length=10, choices=DataSource.choices, default=DataSource.USER)
    coordinate_source = models.CharField(max_length=8, choices=CoordinateSource.choices, blank=True, help_text="How the coordinates were obtained.")
    approximate = models.BooleanField(default=False, help_text="Coordinates are an area's centre (e.g. a street or district), not an exact spot.")
    provider = models.CharField(max_length=30, blank=True, help_text="External provider of the search result, e.g. geoapify.")
    visited = models.BooleanField(default=False)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    # A freely licensed photo of this exact place (Wikimedia Commons), matched by coordinates
    # and name, never by name alone. Empty when none was found; credit and licence are kept
    # because the licence requires showing them.
    photo_url = models.URLField(max_length=800, blank=True)
    photo_credit = models.CharField(max_length=300, blank=True)
    photo_license = models.CharField(max_length=80, blank=True)
    photo_license_url = models.URLField(max_length=400, blank=True)
    photo_source_url = models.URLField(max_length=600, blank=True, help_text="The image's page on Wikimedia Commons.")
    reference_url = models.URLField(max_length=600, blank=True, help_text="Encyclopedia article about this place.")
    photo_checked_at = models.DateTimeField(null=True, blank=True, help_text="When a photo was last looked up; null means not yet.")
    opening_hours = models.CharField(max_length=500, blank=True, help_text="OpenStreetMap opening_hours value, from the places provider. Never typed by the AI.")
    website = models.URLField(max_length=600, blank=True, help_text="The place's own website, from the places provider.")
    details_checked_at = models.DateTimeField(null=True, blank=True, help_text="When opening hours and website were last fetched; null means not yet.")

    class Meta:
        ordering = ["name", "id"]
        indexes = [models.Index(fields=["trip", "category"])]
        constraints = [
            models.CheckConstraint(condition=Q(latitude__isnull=True) | (Q(latitude__gte=-90) & Q(latitude__lte=90)), name="location_lat_range"),
            models.CheckConstraint(condition=Q(longitude__isnull=True) | (Q(longitude__gte=-180) & Q(longitude__lte=180)), name="location_lng_range"),
            models.CheckConstraint(
                condition=(Q(latitude__isnull=True) & Q(longitude__isnull=True)) | (Q(latitude__isnull=False) & Q(longitude__isnull=False)),
                name="location_coords_together",
            ),
        ]

    def __str__(self) -> str:
        return self.name

    @property
    def has_coordinates(self) -> bool:
        return self.latitude is not None and self.longitude is not None


class ProviderCache(models.Model):
    """Cached responses from external providers (search, routes, weather), shared by all users."""

    key = models.CharField(max_length=64, unique=True)
    kind = models.CharField(max_length=20)
    payload = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)


class ProviderCall(models.Model):
    """One outbound call to an external provider, for daily limits. Never stores keys or full URLs."""

    provider = models.CharField(max_length=20)
    kind = models.CharField(max_length=20)
    credits = models.PositiveIntegerField(default=1, help_text="Provider credits this call is charged (Geoapify routes cost one per waypoint pair).")
    ok = models.BooleanField(default=True)
    status_code = models.PositiveIntegerField(null=True, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)


class PlaceVote(models.Model):
    """A member is keen on a (non-restaurant) place. Restaurants keep their own up/down votes."""

    location = models.ForeignKey(SavedLocation, on_delete=models.CASCADE, related_name="votes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["location", "user"], name="one_place_vote_per_member")]


class PlaceComment(TimeStampedModel):
    """Discussion on a suggested place, visible to the whole trip."""

    location = models.ForeignKey(SavedLocation, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    body = models.TextField(max_length=1000)

    class Meta:
        ordering = ["created_at", "id"]
