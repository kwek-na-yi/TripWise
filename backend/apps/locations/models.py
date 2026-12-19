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
    data_source = models.CharField(max_length=10, choices=DataSource.choices, default=DataSource.USER)
    visited = models.BooleanField(default=False)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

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
