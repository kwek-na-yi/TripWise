"""Currency conversion.

Rate resolution order for ``from -> to``:

1. The user's own manual override (direct or inverse).
2. The most recent live-provider rate (direct, inverse, or crossed via USD).
3. The most recent sample rate (crossed via USD) — flagged ``is_sample``.

Historical expenses store their own exchange rate and are never recalculated
with today's rate; this service is only used for new conversions.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone

from apps.core.money import q

from .models import Currency, CurrencyRate
from .providers import SampleRateProvider, get_provider

RATE_PLACES = Decimal("0.0000000001")
logger = logging.getLogger(__name__)


class RateUnavailable(Exception):
    pass


@dataclass
class ResolvedRate:
    base: str
    quote: str
    rate: Decimal
    source: str
    as_of: datetime | None
    is_sample: bool

    def as_dict(self):
        return {
            "from": self.base,
            "to": self.quote,
            "rate": str(self.rate.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)),
            "inverse_rate": str((Decimal(1) / self.rate).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)) if self.rate else "0",
            "source": self.source,
            "as_of": self.as_of,
            "is_sample": self.is_sample,
        }


def _latest(base: str, quote: str, source: str, user=None) -> CurrencyRate | None:
    qs = CurrencyRate.objects.filter(source=source)
    if source == CurrencyRate.Source.MANUAL:
        qs = qs.filter(created_by=user)
    return qs.filter(Q(base_id=base, quote_id=quote) | Q(base_id=quote, quote_id=base)).order_by("-as_of", "-id").first()


def _orient(row: CurrencyRate, base: str) -> Decimal:
    return row.rate if row.base_id == base else (Decimal(1) / row.rate)


def _via_usd(base: str, quote: str, source: str) -> tuple[Decimal, datetime] | None:
    a = _latest("USD", base, source) if base != "USD" else None
    b = _latest("USD", quote, source) if quote != "USD" else None
    if (base != "USD" and not a) or (quote != "USD" and not b):
        return None
    usd_to_base = _orient(a, "USD") if a else Decimal(1)
    usd_to_quote = _orient(b, "USD") if b else Decimal(1)
    stamps = [r.as_of for r in (a, b) if r]
    as_of = min(stamps) if stamps else None
    return (usd_to_quote / usd_to_base), as_of


REFRESH_AFTER = timedelta(hours=12)
# The provider publishes once a day. Once the stored rates are older than that (plus a margin), a
# newer set is out, even if we fetched only a few hours ago (just before it was published).
PUBLISHED_EVERY = timedelta(hours=24, minutes=30)
RETRY_AFTER = 3600  # seconds between attempts when the provider is down (and its terms ask for <= 1/hour)


def ensure_fresh() -> None:
    """Fetch live rates when the stored ones are over 12 hours old or a newer day's rates are out.

    At most one attempt an hour; a fetch that brings nothing newer stores nothing.
    """
    provider = get_provider()
    if provider.is_sample or settings.TESTING:
        return
    latest = (
        CurrencyRate.objects.filter(source=CurrencyRate.Source.PROVIDER, provider=provider.name)
        .order_by("-created_at")
        .values_list("created_at", "as_of")
        .first()
    )
    now = timezone.now()
    if latest and now - latest[0] < REFRESH_AFTER and now - latest[1] < PUBLISHED_EVERY:
        return
    if not cache.add("fx-refresh-attempt", 1, RETRY_AFTER):
        return  # another request is fetching, or the last attempt was under an hour ago
    try:
        snapshot = provider.fetch("USD")
        if latest and snapshot.as_of <= latest[1]:
            return  # the provider hasn't published a newer day yet
        store_snapshot(snapshot)
    except Exception:  # noqa: BLE001 - stored (older) rates keep working
        logger.warning("Exchange-rate refresh from %s failed", provider.name)


def resolve_rate(base: str, quote: str, user=None) -> ResolvedRate:
    base, quote = base.upper(), quote.upper()
    if base == quote:
        return ResolvedRate(base, quote, Decimal(1), "IDENTITY", None, False)
    ensure_fresh()

    if user is not None and getattr(user, "is_authenticated", False):
        manual = _latest(base, quote, CurrencyRate.Source.MANUAL, user)
        if manual:
            return ResolvedRate(base, quote, _orient(manual, base), "MANUAL", manual.as_of, False)

    for source, is_sample in ((CurrencyRate.Source.PROVIDER, False), (CurrencyRate.Source.SAMPLE, True)):
        direct = _latest(base, quote, source)
        if direct:
            return ResolvedRate(base, quote, _orient(direct, base), source, direct.as_of, is_sample)
        crossed = _via_usd(base, quote, source)
        if crossed:
            return ResolvedRate(base, quote, crossed[0], source, crossed[1], is_sample)

    # Fall back to the in-code sample table so conversion works even before seeding (flagged as sample).
    snap = SampleRateProvider().fetch("USD")
    if base in snap.rates and quote in snap.rates:
        return ResolvedRate(base, quote, snap.rates[quote] / snap.rates[base], "SAMPLE" if snap.is_sample else "PROVIDER", snap.as_of, snap.is_sample)
    raise RateUnavailable(f"No exchange rate available for {base} → {quote}.")


def convert(amount: Decimal, base: str, quote: str, user=None) -> dict:
    resolved = resolve_rate(base, quote, user)
    result = resolved.as_dict()
    result["amount"] = str(q(amount))
    result["converted"] = str(q(Decimal(amount) * resolved.rate))
    return result


def store_snapshot(snapshot) -> int:
    """Persist a provider snapshot as CurrencyRate rows (base -> each quote)."""
    source = CurrencyRate.Source.SAMPLE if snapshot.is_sample else CurrencyRate.Source.PROVIDER
    known = set(Currency.objects.values_list("code", flat=True))
    rows = [
        CurrencyRate(
            base_id=snapshot.base,
            quote_id=code,
            rate=rate.quantize(RATE_PLACES),
            source=source,
            provider=snapshot.provider,
            as_of=snapshot.as_of,
        )
        for code, rate in snapshot.rates.items()
        if code != snapshot.base and code in known
    ]
    if source == CurrencyRate.Source.SAMPLE:
        CurrencyRate.objects.filter(source=source, base_id=snapshot.base).delete()
    CurrencyRate.objects.bulk_create(rows)
    return len(rows)
