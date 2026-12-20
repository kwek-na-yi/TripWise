from rest_framework import serializers

from apps.accounts.serializers import UserSummarySerializer
from apps.core.fields import RelativeImageField
from apps.core.uploads import validate_image
from apps.currencies.models import Currency

from .models import AuditLog, Trip, TripInvitation, TripMembership


class MembershipSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = TripMembership
        fields = ["id", "user", "role", "joined_at"]
        read_only_fields = ["id", "user", "joined_at"]


class TripSerializer(serializers.ModelSerializer):
    base_currency = serializers.SlugRelatedField(slug_field="code", queryset=Currency.objects.filter(is_active=True), required=False)
    destination_currency = serializers.SlugRelatedField(slug_field="code", queryset=Currency.objects.filter(is_active=True), required=False)
    cover_image = RelativeImageField(required=False, allow_null=True, validators=[validate_image])
    budget = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=0, required=False)
    status = serializers.CharField(read_only=True)
    duration_days = serializers.IntegerField(read_only=True)
    members = serializers.SerializerMethodField()
    my_role = serializers.SerializerMethodField()
    created_by = UserSummarySerializer(read_only=True)
    # True once the destination photo lookup has run (found or not), so the app stops asking.
    destination_photo_checked = serializers.SerializerMethodField()

    class Meta:
        model = Trip
        fields = [
            "id", "name", "destination", "start_date", "end_date", "base_currency", "destination_currency",
            "budget", "description", "cover_image", "destination_photo", "destination_photo_checked", "status", "duration_days", "members", "my_role",
            "created_by", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "destination_photo", "created_at", "updated_at"]

    def get_destination_photo_checked(self, obj):
        return obj.destination_photo_checked_at is not None

    def get_members(self, obj):
        memberships = getattr(obj, "prefetched_memberships", None)
        if memberships is None:
            memberships = obj.memberships.select_related("user__profile").all()
        return MembershipSerializer(memberships, many=True).data

    def get_my_role(self, obj):
        request = self.context.get("request")
        if not request:
            return None
        for m in getattr(obj, "prefetched_memberships", None) or obj.memberships.all():
            if m.user_id == request.user.id:
                return m.role
        return None

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give your trip a name.")
        return value

    def validate(self, attrs):
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        if start and end and end < start:
            raise serializers.ValidationError({"end_date": ["End date must be on or after the start date."]})
        if start and end and (end - start).days > 365:
            raise serializers.ValidationError({"end_date": ["Trips can be at most one year long."]})
        return attrs


class InvitationSerializer(serializers.ModelSerializer):
    created_by = UserSummarySerializer(read_only=True)
    accepted_by = UserSummarySerializer(read_only=True)
    is_expired = serializers.BooleanField(read_only=True)
    trip_name = serializers.CharField(source="trip.name", read_only=True)

    class Meta:
        model = TripInvitation
        fields = ["id", "kind", "email", "code", "token", "status", "created_by", "created_at", "expires_at", "accepted_by", "accepted_at", "use_count", "is_expired", "trip_name"]
        read_only_fields = fields


class EmailInviteSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()


class JoinCodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=16)

    def validate_code(self, value):
        return value.strip().upper().replace("-", "").replace(" ", "")


class RoleSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=TripMembership.Role.choices)


class InvitationPreviewSerializer(serializers.ModelSerializer):
    """What an invitee may see before joining (no member financials)."""

    trip = serializers.SerializerMethodField()
    created_by = UserSummarySerializer(read_only=True)
    is_expired = serializers.BooleanField(read_only=True)

    class Meta:
        model = TripInvitation
        fields = ["token", "kind", "email", "status", "expires_at", "is_expired", "created_by", "trip"]

    def get_trip(self, obj):
        t = obj.trip
        return {
            "id": t.id,
            "name": t.name,
            "destination": t.destination,
            "start_date": t.start_date,
            "end_date": t.end_date,
            "member_count": t.memberships.count(),
            "cover_image": t.cover_image.url if t.cover_image else None,
        }


class AuditLogSerializer(serializers.ModelSerializer):
    actor = UserSummarySerializer(read_only=True)

    class Meta:
        model = AuditLog
        fields = ["id", "action", "summary", "target_type", "target_id", "data", "actor", "created_at"]
