from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer

from .models import SavedLocation


class SavedLocationSerializer(serializers.ModelSerializer):
    added_by = UserSummarySerializer(read_only=True)
    is_restaurant = serializers.SerializerMethodField()
    restaurant_id = serializers.SerializerMethodField()
    category_label = serializers.CharField(source="get_category_display", read_only=True)

    class Meta:
        model = SavedLocation
        fields = [
            "id", "name", "address", "latitude", "longitude", "category", "category_label", "description", "notes",
            "estimated_duration_minutes", "preferred_visit_time", "external_place_id", "data_source", "visited",
            "added_by", "is_restaurant", "restaurant_id", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "data_source", "added_by", "created_at", "updated_at"]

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
        return attrs


class LocationRefSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedLocation
        fields = ["id", "name", "address", "latitude", "longitude", "category"]
