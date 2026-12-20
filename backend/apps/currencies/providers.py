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


class OpenERAPIProvider(ExchangeRateProvider):
    """ExchangeRate-API's open access endpoint (https://www.exchangerate-api.com/docs/free).

    Free, no key or account; daily mid-market rates for 160+ currencies including TWD (which the ECB
    feed lacks). Terms: attribution ("Rates By Exchange Rate API") and no more than one request an
    hour, which ``services.ensure_fresh`` respects (it fetches at most about once a day).
    """

    name = "open-er-api"
    url = "https://open.er-api.com/v6/latest/{base}"
    attribution = "Rates By Exchange Rate API"
    attribution_url = "https://www.exchangerate-api.com"

    def fetch(self, base: str = "USD") -> RateSnapshot:
        import json
        import urllib.request

        req = urllib.request.Request(self.url.format(base=base), headers={"User-Agent": "TripWise/1.0", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as res:  # noqa: S310 - fixed https URL
            data = json.load(res)
        if data.get("result") != "success" or not isinstance(data.get("rates"), dict):
            raise ValueError("The exchange-rate service returned no rates.")
        rates = {str(k).upper(): Decimal(str(v)) for k, v in data["rates"].items() if isinstance(v, (int, float)) and v > 0}
        as_of = dt.datetime.fromtimestamp(int(data["time_last_update_unix"]), tz=dt.timezone.utc)
        return RateSnapshot(base=base, rates=rates, as_of=as_of, provider=self.name, is_sample=False)


PROVIDERS: dict[str, type[ExchangeRateProvider]] = {"sample": SampleRateProvider, "open-er-api": OpenERAPIProvider}


def get_provider() -> ExchangeRateProvider:
    cls = PROVIDERS.get(settings.EXCHANGE_RATE_PROVIDER, SampleRateProvider)
    return cls()
