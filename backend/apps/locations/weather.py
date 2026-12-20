"""Trip weather from Open-Meteo (https://open-meteo.com): keyless, free for non-commercial use
(fewer than 10,000 calls/day), data under CC BY 4.0, so it is always shown with attribution.

Forecasts are cached for WEATHER_CACHE_HOURS per location, so opening pages reads the cache rather
than calling Open-Meteo. Only days inside the forecast window (16 days) get a forecast; nothing is
guessed for later dates.
"""

from __future__ import annotations

from datetime import date, timedelta

from django.conf import settings
from django.utils import timezone

from . import external
from .models import SavedLocation

FORECAST = "https://api.open-meteo.com/v1/forecast"
GEOCODE = "https://geocoding-api.open-meteo.com/v1/search"
ATTRIBUTION = "Weather data by Open-Meteo.com (CC BY 4.0)"
FORECAST_DAYS = 16
WET_PROBABILITY = 60  # % chance of precipitation at which we suggest indoor options

# WMO weather interpretation codes → short summaries.
WMO = {
    0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog",
    51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
    61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
    80: "Rain showers", 81: "Rain showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers",
    95: "Thunderstorms", 96: "Thunderstorms with hail", 99: "Thunderstorms with hail",
}


def enabled() -> bool:
    return settings.WEATHER_PROVIDER == "open-meteo"


def _where(trip) -> dict | None:
    """Prefer the centre of the trip's saved places; otherwise look up the destination name."""
    pts = list(SavedLocation.objects.filter(trip=trip, latitude__isnull=False).values_list("latitude", "longitude"))
    if pts:
        lat = sum(float(a) for a, _ in pts) / len(pts)
        lng = sum(float(b) for _, b in pts) / len(pts)
        return {"latitude": round(lat, 3), "longitude": round(lng, 3), "label": "Around your saved places", "basis": "saved_places"}
    name = trip.destination.split(",")[0].strip()
    return geocode(name) if name else None


def geocode(name: str) -> dict | None:
    """Centre of a named place (Open-Meteo geocoding, keyless, cached 30 days)."""
    key = external.cache_key("om-geocode-v2", name.lower())
    hit = external.cached(key)
    if hit is None:
        data = external.call("open-meteo", "geocode", GEOCODE, {"name": name, "count": 1, "language": "en", "format": "json"}, timeout=8)
        res = (data.get("results") or [None])[0]
        hit = (
            {
                "latitude": round(res["latitude"], 3),
                "longitude": round(res["longitude"], 3),
                "label": f"{res.get('name', name)}, {res.get('country', '')}".strip(", "),
                "country": res.get("country", ""),
                "country_code": (res.get("country_code") or "").upper(),
                "basis": "destination",
            }
            if res
            else {}
        )
        external.store(key, "geocode", hit, timedelta(days=30))
    return hit or None


def trip_forecast(trip) -> dict:
    base = {"available": False, "source": "Open-Meteo", "attribution": ATTRIBUTION, "days": [], "location": None, "fetched_at": None}
    if not enabled():
        return {**base, "message": "Weather is turned off on this server."}
    today = timezone.localdate()
    start, end = max(trip.start_date, today), min(trip.end_date, today + timedelta(days=FORECAST_DAYS - 1))
    if trip.end_date < today:
        return {**base, "message": "This trip is over, so there's no forecast."}
    where = _where(trip)
    if not where:
        return {**base, "message": "Add a place with a location to see the weather."}
    if start > end:
        return {**base, "location": where, "message": f"Forecasts are available up to {FORECAST_DAYS} days ahead. Check back from {(trip.start_date - timedelta(days=FORECAST_DAYS - 1)).strftime('%d %b')}."}
    key = external.cache_key("om-forecast", where["latitude"], where["longitude"], start, end)
    hit = external.cached(key)
    if hit is None:
        data = external.call(
            "open-meteo", "forecast", FORECAST,
            {
                "latitude": where["latitude"], "longitude": where["longitude"], "timezone": "auto",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum",
                "start_date": start.isoformat(), "end_date": end.isoformat(),
            },
            timeout=8,
        )
        d = data.get("daily") or {}
        days = []
        for i, day in enumerate(d.get("time") or []):
            def val(k):
                arr = d.get(k) or []
                return arr[i] if i < len(arr) else None
            code, prob = val("weather_code"), val("precipitation_probability_max")
            days.append({
                "date": day, "code": code, "summary": WMO.get(code, "—") if code is not None else "—",
                "temp_max": val("temperature_2m_max"), "temp_min": val("temperature_2m_min"),
                "precip_probability": prob, "precip_mm": val("precipitation_sum"),
                "wet": prob is not None and prob >= WET_PROBABILITY,
            })
        hit = {"days": days, "fetched_at": timezone.now().isoformat(), "units": {"temp": "°C", "precip": "mm"}}
        external.store(key, "forecast", hit, timedelta(hours=settings.WEATHER_CACHE_HOURS))
    return {**base, "available": bool(hit["days"]), "location": where, **hit}


def day_index(trip, d: date) -> int:
    return (d - trip.start_date).days + 1
