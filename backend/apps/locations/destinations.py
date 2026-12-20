"""Destination lookup for trip setup: where a typed destination is, and the currency used there.

Country -> currency is the official ISO 4217 currency of each country, limited to currencies
TripWise supports. Nothing is guessed: unknown countries return no currency and the member picks.
"""

from __future__ import annotations

from apps.currencies.models import Currency

from . import external, weather

EUROZONE = "AT BE HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES AD MC SM VA ME XK".split()
COUNTRY_CURRENCY = {
    "SG": "SGD", "TW": "TWD", "JP": "JPY", "KR": "KRW", "MY": "MYR", "TH": "THB", "ID": "IDR", "VN": "VND",
    "PH": "PHP", "HK": "HKD", "CN": "CNY", "IN": "INR", "AU": "AUD", "NZ": "NZD", "US": "USD", "CA": "CAD",
    "GB": "GBP", "CH": "CHF", "LI": "CHF", "PR": "USD", "GU": "USD", "EC": "USD", "SV": "USD", "PA": "USD",
    **{c: "EUR" for c in EUROZONE},
}


def lookup(query: str) -> dict:
    name = query.split(",")[0].strip()
    if len(name) < 2:
        return {"found": False}
    try:
        where = weather.geocode(name)
    except external.ProviderError:
        return {"found": False, "unavailable": True}
    if not where:
        return {"found": False}
    code = COUNTRY_CURRENCY.get(where.get("country_code", ""))
    if code and not Currency.objects.filter(code=code, is_active=True).exists():
        code = None
    return {"found": True, "label": where["label"], "country": where.get("country", ""), "currency": code}
