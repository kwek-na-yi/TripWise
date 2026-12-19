from django.conf import settings
from django.db import models


class Currency(models.Model):
    code = models.CharField(max_length=3, primary_key=True)
    name = models.CharField(max_length=64)
    symbol = models.CharField(max_length=8, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]
        verbose_name_plural = "currencies"

    def __str__(self) -> str:
        return self.code


class CurrencyRate(models.Model):
    """A quoted rate: 1 ``base`` = ``rate`` ``quote``.

    ``SAMPLE`` rates are clearly-labelled development data. ``MANUAL`` rates are
    user overrides (scoped to ``created_by``). ``PROVIDER`` rates come from a
    live exchange-rate provider once one is configured.
    """

    class Source(models.TextChoices):
        SAMPLE = "SAMPLE", "Sample (development)"
        MANUAL = "MANUAL", "Manual override"
        PROVIDER = "PROVIDER", "Live provider"

    base = models.ForeignKey(Currency, on_delete=models.CASCADE, related_name="+")
    quote = models.ForeignKey(Currency, on_delete=models.CASCADE, related_name="+")
    rate = models.DecimalField(max_digits=20, decimal_places=10)
    source = models.CharField(max_length=10, choices=Source.choices)
    provider = models.CharField(max_length=40, blank=True)
    as_of = models.DateTimeField()
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="rate_overrides")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-as_of", "-id"]
        indexes = [models.Index(fields=["base", "quote", "source", "-as_of"])]
        constraints = [
            models.CheckConstraint(condition=models.Q(rate__gt=0), name="currency_rate_positive"),
            models.UniqueConstraint(fields=["base", "quote", "created_by"], condition=models.Q(source="MANUAL"), name="unique_manual_override_per_user"),
        ]

    def __str__(self) -> str:
        return f"1 {self.base_id} = {self.rate} {self.quote_id} ({self.source})"
