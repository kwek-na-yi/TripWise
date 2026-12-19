import json
from decimal import Decimal

from rest_framework import serializers

from apps.accounts.models import User
from apps.accounts.serializers import UserSummarySerializer
from apps.core.uploads import validate_receipt
from apps.currencies.models import Currency
from apps.locations.models import SavedLocation
from apps.locations.serializers import LocationRefSerializer

from .models import Expense, ExpenseCategory, ExpenseSplit, SpendingGoal, VendorPayment


class SplitReadSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = ExpenseSplit
        fields = ["user", "share_amount", "base_share_amount", "percentage"]


class VendorPaymentSerializer(serializers.ModelSerializer):
    paid_by = UserSummarySerializer(read_only=True)
    currency = serializers.CharField(source="currency_id", read_only=True)

    class Meta:
        model = VendorPayment
        fields = ["id", "paid_by", "amount", "currency", "method", "paid_at", "reversed"]


class ExpenseSerializer(serializers.ModelSerializer):
    currency = serializers.CharField(source="currency_id", read_only=True)
    payer = UserSummarySerializer(read_only=True)
    created_by = UserSummarySerializer(read_only=True)
    modified_by = UserSummarySerializer(read_only=True)
    splits = SplitReadSerializer(many=True, read_only=True)
    location = LocationRefSerializer(read_only=True)
    effective_status = serializers.CharField(read_only=True)
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    has_receipt = serializers.SerializerMethodField()
    receipt_name = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    vendor_payments = VendorPaymentSerializer(many=True, read_only=True)

    class Meta:
        model = Expense
        fields = [
            "id", "description", "category", "category_label", "status", "effective_status",
            "amount", "currency", "exchange_rate", "rate_source", "rate_as_of", "base_amount", "home_currency", "home_rate", "home_rate_source", "home_rate_as_of",
            "expense_date", "payment_deadline", "payment_method", "booking_url", "booking_reference",
            "payer", "split_method", "splits", "location", "notes", "paid_at",
            "has_receipt", "receipt_name", "can_edit", "vendor_payments",
            "created_by", "modified_by", "created_at", "updated_at",
        ]

    def get_has_receipt(self, obj):
        return bool(obj.receipt)

    def get_receipt_name(self, obj):
        return obj.receipt.name.rsplit("/", 1)[-1] if obj.receipt else None

    def get_can_edit(self, obj):
        membership = self.context.get("membership")
        request = self.context.get("request")
        if not membership or not request:
            return False
        return can_edit_expense(obj, request.user, membership)


def can_edit_expense(expense, user, membership) -> bool:
    return membership.is_manager or expense.created_by_id == user.id or expense.payer_id == user.id


class JSONListField(serializers.Field):
    """Accepts a list, or a JSON-encoded list (for multipart form submissions)."""

    def to_internal_value(self, data):
        if isinstance(data, str):
            try:
                data = json.loads(data)
            except ValueError:
                raise serializers.ValidationError("Invalid JSON.")
        if not isinstance(data, list):
            raise serializers.ValidationError("Expected a list.")
        for item in data:
            if not isinstance(item, dict) or "user" not in item:
                raise serializers.ValidationError("Each split needs a 'user'.")
        return data

    def to_representation(self, value):
        return value


class ExpenseWriteSerializer(serializers.Serializer):
    description = serializers.CharField(max_length=200)
    category = serializers.ChoiceField(choices=ExpenseCategory.choices, default=ExpenseCategory.OTHER)
    status = serializers.ChoiceField(choices=Expense.Status.choices, default=Expense.Status.PAID)
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    currency = serializers.SlugRelatedField(slug_field="code", queryset=Currency.objects.filter(is_active=True))
    exchange_rate = serializers.DecimalField(max_digits=20, decimal_places=10, min_value=Decimal("0.0000000001"), required=False, allow_null=True)
    expense_date = serializers.DateField(required=False)
    payment_deadline = serializers.DateField(required=False, allow_null=True)
    payment_method = serializers.ChoiceField(choices=Expense.PaymentMethod.choices, required=False, allow_blank=True)
    booking_url = serializers.URLField(max_length=500, required=False, allow_blank=True)
    booking_reference = serializers.CharField(max_length=100, required=False, allow_blank=True)
    payer = serializers.PrimaryKeyRelatedField(queryset=User.objects.all(), required=False, allow_null=True)
    split_method = serializers.ChoiceField(choices=Expense.SplitMethod.choices, default=Expense.SplitMethod.EQUAL)
    splits = JSONListField()
    location = serializers.PrimaryKeyRelatedField(queryset=SavedLocation.objects.all(), required=False, allow_null=True)
    notes = serializers.CharField(max_length=2000, required=False, allow_blank=True)
    receipt = serializers.FileField(required=False, allow_null=True, validators=[validate_receipt])
    remove_receipt = serializers.BooleanField(required=False, default=False)

    def validate_description(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Describe the expense.")
        return value

    def validate(self, attrs):
        trip = self.context["trip"]
        member_ids = set(trip.memberships.values_list("user_id", flat=True))
        payer = attrs["payer"] if "payer" in attrs else getattr(self.instance, "payer", None)
        status = attrs.get("status", getattr(self.instance, "status", None))
        if payer is not None and payer.id not in member_ids:
            raise serializers.ValidationError({"payer": ["The payer must be a member of this trip."]})
        if status in (Expense.Status.PAID, Expense.Status.PENDING) and payer is None:
            raise serializers.ValidationError({"payer": ["Choose who pays the vendor (the main payer)."]})

        if "splits" in attrs:
            for entry in attrs["splits"]:
                try:
                    uid = int(entry["user"])
                except (TypeError, ValueError):
                    raise serializers.ValidationError({"splits": ["Invalid participant."]})
                if uid not in member_ids:
                    raise serializers.ValidationError({"splits": ["All participants must be members of this trip."]})

        location = attrs.get("location")
        if location is not None and location.trip_id != trip.id:
            raise serializers.ValidationError({"location": ["That place belongs to another trip."]})
        return attrs


class ExpenseStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=Expense.Status.choices)
    payment_method = serializers.ChoiceField(choices=Expense.PaymentMethod.choices, required=False, allow_blank=True)
    paid_at = serializers.DateTimeField(required=False)


class SpendingGoalSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    category_label = serializers.SerializerMethodField()

    class Meta:
        model = SpendingGoal
        fields = ["id", "category", "category_label", "amount", "created_at"]
        read_only_fields = ["id", "created_at"]

    def get_category_label(self, obj):
        return obj.get_category_display() if obj.category else "Whole trip"


class ParseRequestSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=500)
