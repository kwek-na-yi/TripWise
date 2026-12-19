from decimal import Decimal, InvalidOperation

from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.exceptions import error_response

from .models import Currency, CurrencyRate
from .services import RateUnavailable, convert, resolve_rate


class CurrencySerializer(serializers.ModelSerializer):
    class Meta:
        model = Currency
        fields = ["code", "name", "symbol"]


class OverrideSerializer(serializers.ModelSerializer):
    base = serializers.SlugRelatedField(slug_field="code", queryset=Currency.objects.filter(is_active=True))
    quote = serializers.SlugRelatedField(slug_field="code", queryset=Currency.objects.filter(is_active=True))
    rate = serializers.DecimalField(max_digits=20, decimal_places=10, min_value=Decimal("0.0000000001"))

    class Meta:
        model = CurrencyRate
        fields = ["id", "base", "quote", "rate", "as_of"]
        read_only_fields = ["id", "as_of"]

    def validate(self, attrs):
        if attrs["base"] == attrs["quote"]:
            raise serializers.ValidationError({"quote": ["Choose two different currencies."]})
        return attrs


def _code(value: str | None, field: str) -> str:
    code = (value or "").upper()
    if not Currency.objects.filter(code=code, is_active=True).exists():
        raise serializers.ValidationError({field: [f"Unsupported currency '{value}'."]})
    return code


class CurrencyListView(APIView):
    def get(self, request):
        return Response(CurrencySerializer(Currency.objects.filter(is_active=True), many=True).data)


class ConvertView(APIView):
    """GET /api/currencies/convert?from=SGD&to=TWD&amount=100"""

    def get(self, request):
        base = _code(request.query_params.get("from"), "from")
        quote = _code(request.query_params.get("to"), "to")
        try:
            amount = Decimal(request.query_params.get("amount", "1"))
        except InvalidOperation:
            raise serializers.ValidationError({"amount": ["Enter a valid number."]})
        if amount < 0 or amount > Decimal("1000000000000"):
            raise serializers.ValidationError({"amount": ["Amount must be between 0 and 1,000,000,000,000."]})
        try:
            return Response(convert(amount, base, quote, request.user))
        except RateUnavailable as exc:
            return error_response(str(exc), "rate_unavailable", status.HTTP_404_NOT_FOUND)


class RateView(APIView):
    """GET /api/currencies/rate?from=SGD&to=TWD"""

    def get(self, request):
        base = _code(request.query_params.get("from"), "from")
        quote = _code(request.query_params.get("to"), "to")
        try:
            return Response(resolve_rate(base, quote, request.user).as_dict())
        except RateUnavailable as exc:
            return error_response(str(exc), "rate_unavailable", status.HTTP_404_NOT_FOUND)


class OverrideListView(APIView):
    """The current user's manual exchange-rate overrides."""

    def get(self, request):
        qs = CurrencyRate.objects.filter(source=CurrencyRate.Source.MANUAL, created_by=request.user)
        return Response(OverrideSerializer(qs, many=True).data)

    def post(self, request):
        serializer = OverrideSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        # One override per pair (either direction) per user.
        CurrencyRate.objects.filter(source=CurrencyRate.Source.MANUAL, created_by=request.user, base=data["quote"], quote=data["base"]).delete()
        obj, _ = CurrencyRate.objects.update_or_create(
            source=CurrencyRate.Source.MANUAL,
            created_by=request.user,
            base=data["base"],
            quote=data["quote"],
            defaults={"rate": data["rate"], "as_of": timezone.now(), "provider": "manual"},
        )
        return Response(OverrideSerializer(obj).data, status=status.HTTP_201_CREATED)


class OverrideDetailView(APIView):
    def delete(self, request, pk):
        deleted, _ = CurrencyRate.objects.filter(pk=pk, source=CurrencyRate.Source.MANUAL, created_by=request.user).delete()
        if not deleted:
            return error_response("Override not found.", "not_found", status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)
