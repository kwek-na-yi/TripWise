from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer

from .models import SavedLocation


class SavedLocationSerializer(serializers.ModelSerializer):
    added_by = UserSummarySerializer(read_only=True)
    is_restaurant = serializers.SerializerMethodField()
    restaurant_id = serializers.SerializerMethodField()
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    days = serializers.SerializerMethodField()

    class Meta:
        model = SavedLocation
        fields = [
            "id", "name", "address", "latitude", "longitude", "category", "category_label", "description", "notes",
            "estimated_duration_minutes", "preferred_visit_time", "external_place_id", "data_source", "visited",
            "coordinate_source", "approximate", "provider", "days",
            "added_by", "is_restaurant", "restaurant_id", "created_at", "updated_at",
            "photo_url", "photo_credit", "photo_license", "photo_license_url", "photo_source_url", "reference_url", "photo_checked_at",
            "opening_hours", "website", "details_checked_at",
        ]
        read_only_fields = [
            "opening_hours", "website", "details_checked_at",
            "id", "data_source", "provider", "added_by", "created_at", "updated_at",
            "photo_url", "photo_credit", "photo_license", "photo_license_url", "photo_source_url", "reference_url", "photo_checked_at",
        ]

    def get_days(self, obj):
        """Itinerary days this place is planned on (from the shared stop data)."""
        start = obj.trip.start_date
        seen, out = set(), []
        for stop in obj.itinerary_stops.all():
            d = stop.day
            if d.id in seen:
                continue
            seen.add(d.id)
            out.append({"id": d.id, "date": d.date, "index": (d.date - start).days + 1, "stop_id": stop.id})
        return sorted(out, key=lambda x: x["date"])

    def get_is_restaurant(self, obj):
        return hasattr(obj, "restaurant")

    def get_restaurant_id(self, obj):
        r = getattr(obj, "restaurant", None)
        return r.id if r else None

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Name is required.")
        return value

    def validate(self, attrs):
        lat = attrs.get("latitude", getattr(self.instance, "latitude", None))
        lng = attrs.get("longitude", getattr(self.instance, "longitude", None))
        if (lat is None) != (lng is None):
            raise serializers.ValidationError({"latitude": ["Provide both latitude and longitude, or neither."]})
        touched = "latitude" in attrs or "longitude" in attrs
        if not touched:
            attrs.pop("coordinate_source", None)
            attrs.pop("approximate", None)
        elif lat is None:
            attrs["coordinate_source"], attrs["approximate"] = "", False
        else:
            # Coordinates changed: record how. A search result keeps SEARCH only if it came with its id.
            src = attrs.get("coordinate_source") or "MANUAL"
            if src == "SEARCH" and not (attrs.get("external_place_id") or getattr(self.instance, "external_place_id", "")):
                src = "MANUAL"
            attrs["coordinate_source"] = src
        return attrs


class LocationRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedLocation
        fields = ["id", "name", "address", "latitude", "longitude", "category", "photo_url", "photo_credit", "photo_license"]
