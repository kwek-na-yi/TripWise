"""Provider-independent exchange-rate interface.

To add a live provider later, implement ``ExchangeRateProvider`` and register it
in ``get_provider``; then run ``python manage.py refresh_rates``. Nothing else in
the application needs to change: conversions read stored ``CurrencyRate`` rows.
"""

from __future__ import annotations

import datetime as dt
from abc import ABC, abstractmethod
from dataclasses import dataclass
from decimal import Decimal

from django.conf import settings


@dataclass(frozen=True)
class RateSnapshot:
    base: str
    rates: dict[str, Decimal]
    as_of: dt.datetime
    provider: str
    is_sample: bool


class ExchangeRateProvider(ABC):
    name: str = "abstract"
    is_sample: bool = False

    @abstractmethod
    def fetch(self, base: str = "USD") -> RateSnapshot:
        """Return rates quoted as 1 ``base`` = rate ``quote``."""


# Approximate mid-market rates per 1 USD. DEVELOPMENT SAMPLE DATA ONLY —
# not live, not for real financial decisions. Always labelled "sample" in the UI.
SAMPLE_USD_RATES: dict[str, str] = {
    "USD": "1",
    "SGD": "1.34",
    "TWD": "32.10",
    "JPY": "150.20",
    "KRW": "1380.00",
    "MYR": "4.45",
    "THB": "34.60",
    "IDR": "16050.00",
    "VND": "25400.00",
    "PHP": "57.20",
    "HKD": "7.80",
    "CNY": "7.22",
    "INR": "84.10",
    "AUD": "1.52",
    "NZD": "1.66",
    "CAD": "1.37",
    "EUR": "0.92",
    "GBP": "0.78",
    "CHF": "0.88",
}
SAMPLE_AS_OF = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)


class SampleRateProvider(ExchangeRateProvider):
    name = "sample"
    is_sample = True

    def fetch(self, base: str = "USD") -> RateSnapshot:
        usd = {k: Decimal(v) for k, v in SAMPLE_USD_RATES.items()}
        if base not in usd:
            raise ValueError(f"Unsupported base currency {base}")
        rates = {code: (value / usd[base]) for code, value in usd.items()}
        return RateSnapshot(base=base, rates=rates, as_of=SAMPLE_AS_OF, provider=self.name, is_sample=True)


PROVIDERS: dict[str, type[ExchangeRateProvider]] = {"sample": SampleRateProvider}


def get_provider() -> ExchangeRateProvider:
    cls = PROVIDERS.get(settings.EXCHANGE_RATE_PROVIDER, SampleRateProvider)
    return cls()
