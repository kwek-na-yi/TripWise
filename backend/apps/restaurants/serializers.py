from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer
from apps.locations.models import SavedLocation

from .models import Restaurant

FOOD_CATEGORIES = [SavedLocation.Category.RESTAURANT, SavedLocation.Category.CAFE, SavedLocation.Category.NIGHT_MARKET]

LOCATION_FIELDS = ["name", "address", "latitude", "longitude", "category", "description", "notes", "visited", "estimated_duration_minutes", "preferred_visit_time"]
RESTAURANT_FIELDS = ["cuisine", "price_level", "price_note", "hours_note", "must_try", "dietary", "source_url", "reservation_needed", "status"]


class RestaurantSerializer(serializers.ModelSerializer):
    """Flat representation: the place fields and the food fields together."""

    location_id = serializers.IntegerField(source="location.id", read_only=True)
    name = serializers.CharField(source="location.name", max_length=160)
    address = serializers.CharField(source="location.address", max_length=300, required=False, allow_blank=True)
    latitude = serializers.DecimalField(source="location.latitude", max_digits=9, decimal_places=6, required=False, allow_null=True, validators=[MinValueValidator(Decimal("-90")), MaxValueValidator(Decimal("90"))])
    longitude = serializers.DecimalField(source="location.longitude", max_digits=9, decimal_places=6, required=False, allow_null=True, validators=[MinValueValidator(Decimal("-180")), MaxValueValidator(Decimal("180"))])
    category = serializers.ChoiceField(source="location.category", choices=[(c.value, c.label) for c in FOOD_CATEGORIES], default=SavedLocation.Category.RESTAURANT)
    description = serializers.CharField(source="location.description", max_length=2000, required=False, allow_blank=True)
    notes = serializers.CharField(source="location.notes", max_length=2000, required=False, allow_blank=True)
    visited = serializers.BooleanField(source="location.visited", required=False)
    estimated_duration_minutes = serializers.IntegerField(source="location.estimated_duration_minutes", min_value=5, max_value=600, required=False, allow_null=True)
    preferred_visit_time = serializers.TimeField(source="location.preferred_visit_time", required=False, allow_null=True)
    data_source = serializers.CharField(source="location.data_source", read_only=True)
    added_by = UserSummarySerializer(source="location.added_by", read_only=True)
    photo = serializers.SerializerMethodField()
    votes = serializers.SerializerMethodField()
    wishlist = serializers.SerializerMethodField()
    planned_stops = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = Restaurant
        fields = [
            "id", "location_id", *LOCATION_FIELDS, *RESTAURANT_FIELDS, "verified_rating", "verified_source", "data_source",
            "added_by", "photo", "votes", "wishlist", "planned_stops", "can_edit", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "verified_rating", "verified_source", "created_at", "updated_at"]

    def _user(self):
        return self.context["request"].user

    def get_photo(self, obj):
        """The place's freely licensed photo and its credit, or null (see locations/photos.py)."""
        loc = obj.location
        if not loc.photo_url:
            return None
        return {
            "url": loc.photo_url, "credit": loc.photo_credit, "license": loc.photo_license,
            "license_url": loc.photo_license_url, "source_url": loc.photo_source_url, "reference_url": loc.reference_url,
        }

    def get_votes(self, obj):
        votes = list(obj.votes.all())
        me = next((v.value for v in votes if v.user_id == self._user().id), 0)
        up = sum(1 for v in votes if v.value > 0)
        down = sum(1 for v in votes if v.value < 0)
        return {"up": up, "down": down, "score": up - down, "mine": me}

    def get_wishlist(self, obj):
        wishes = list(obj.wishes.all())
        return {"count": len(wishes), "mine": any(w.user_id == self._user().id for w in wishes)}

    def get_planned_stops(self, obj):
        return [{"id": s.id, "date": s.day.date} for s in obj.location.itinerary_stops.all()]

    def get_can_edit(self, obj):
        membership = self.context.get("membership")
        return bool(membership and (membership.is_manager or obj.location.added_by_id == self._user().id))

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name is required.")
        return value

    def validate(self, attrs):
        loc = attrs.get("location", {})
        inst = getattr(self.instance, "location", None)
        lat = loc.get("latitude", getattr(inst, "latitude", None))
        lng = loc.get("longitude", getattr(inst, "longitude", None))
        if (lat is None) != (lng is None):
            raise serializers.ValidationError({"latitude": ["Provide both latitude and longitude, or neither."]})
        return attrs
