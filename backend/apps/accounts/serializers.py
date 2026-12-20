import re
import zoneinfo

from django.apps import apps as django_apps
from django.contrib.auth import authenticate, password_validation
from django.db import IntegrityError, transaction
from rest_framework import serializers

from apps.core.fields import RelativeImageField
from apps.core.uploads import validate_image

from .models import User, UserProfile

CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


def avatar_url(user):
    profile = getattr(user, "profile", None)
    if profile and profile.avatar:
        return profile.avatar.url
    return None


class UserSummarySerializer(serializers.ModelSerializer):
    """Compact public representation used inside other resources."""

    name = serializers.CharField(read_only=True)
    avatar = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "name", "email", "avatar"]

    def get_avatar(self, obj):
        return avatar_url(obj)


class ProfileSerializer(serializers.ModelSerializer):
    avatar = RelativeImageField(required=False, allow_null=True, validators=[validate_image])

    class Meta:
        model = UserProfile
        fields = ["home_currency", "avatar", "bio", "phone", "timezone"]

    def validate_home_currency(self, value):
        value = value.upper()
        if not CURRENCY_RE.match(value):
            raise serializers.ValidationError("Use a 3-letter ISO currency code, e.g. SGD.")
        try:
            Currency = django_apps.get_model("currencies", "Currency")
        except LookupError:  # currencies app not installed
            return value
        if Currency.objects.exists() and not Currency.objects.filter(code=value).exists():
            raise serializers.ValidationError(f"{value} is not a supported currency.")
        return value

    def validate_timezone(self, value):
        # Times in the app are shown in this zone, so it must be a real IANA zone (tzdata is pinned).
        if value not in zoneinfo.available_timezones():
            raise serializers.ValidationError("Choose a time zone from the list, e.g. Asia/Singapore.")
        return value


class MeSerializer(serializers.ModelSerializer):
    name = serializers.CharField(read_only=True)
    profile = ProfileSerializer()
    google_linked = serializers.SerializerMethodField()
    needs_name = serializers.SerializerMethodField()
    has_password = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "public_id", "email", "name", "display_name", "first_name", "last_name", "email_verified", "date_joined", "profile", "google_linked", "needs_name", "has_password"]
        read_only_fields = ["id", "public_id", "email", "email_verified", "date_joined"]

    def get_needs_name(self, obj):
        return not obj.name_confirmed

    def get_has_password(self, obj):
        return obj.has_usable_password()

    def validate_display_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Please enter your name.")
        return value

    def get_google_linked(self, obj):
        return bool(getattr(obj, "profile", None) and obj.profile.google_sub)

    @transaction.atomic
    def update(self, instance, validated_data):
        profile_data = validated_data.pop("profile", None)
        for key, value in validated_data.items():
            setattr(instance, key, value)
        if "display_name" in validated_data:
            instance.name_confirmed = True
        instance.save()
        if profile_data is not None:
            profile = instance.profile
            for key, value in profile_data.items():
                setattr(profile, key, value)
            profile.save()
        return instance


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8, style={"input_type": "password"})
    display_name = serializers.CharField(max_length=80)
    home_currency = serializers.CharField(max_length=3, required=False, default="SGD")

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def validate_display_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Please enter your name.")
        return value

    def validate_home_currency(self, value):
        return ProfileSerializer().validate_home_currency(value)

    def validate(self, attrs):
        password_validation.validate_password(attrs["password"], User(email=attrs["email"], display_name=attrs["display_name"]))
        return attrs

    def create(self, validated_data):
        try:
            with transaction.atomic():
                return self._create(validated_data)
        except IntegrityError:  # two sign-ups for the same email at the same moment
            raise serializers.ValidationError({"email": ["An account with this email already exists."]}) from None

    def _create(self, validated_data):
        user = User.objects.create_user(
            email=validated_data["email"],
            password=validated_data["password"],
            display_name=validated_data["display_name"],
        )
        user.profile.home_currency = validated_data.get("home_currency") or "SGD"
        user.profile.save(update_fields=["home_currency"])
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = authenticate(self.context.get("request"), email=attrs["email"].strip().lower(), password=attrs["password"])
        if user is None:
            raise serializers.ValidationError({"non_field_errors": ["Incorrect email or password."]})
        if not user.is_active:
            raise serializers.ValidationError({"non_field_errors": ["This account is disabled."]})
        attrs["user"] = user
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Your current password is incorrect.")
        return value

    def validate_new_password(self, value):
        password_validation.validate_password(value, self.context["request"].user)
        return value


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class UidTokenSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()


class PasswordResetConfirmSerializer(UidTokenSerializer):
    new_password = serializers.CharField(write_only=True, min_length=8)


class GoogleAuthSerializer(serializers.Serializer):
    credential = serializers.CharField(help_text="Google ID token from Google Identity Services.")
