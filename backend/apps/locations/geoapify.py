"""Geoapify place search and routing (https://www.geoapify.com).

Free plan (checked Dec 2026): 3,000 credits/day, up to 5 requests/second, no card; attribution
required ("Powered by Geoapify" link + © OpenStreetMap contributors). A geocoding search costs 1
credit; a route costs one credit per waypoint pair, plus one per 500 km of route length.
TripWise caps its own use with GEOAPIFY_DAILY_LIMIT (in credits), caches results, and only calls
Geoapify when a member searches or asks for a route. The key is sent as Geoapify requires (the
``apiKey`` query parameter) from the server only; it is never logged or returned to the browser.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.conf import settings

from . import external
from .providers import PlaceResult, PlacesProvider, register

API = "https://api.geoapify.com/v1"
ATTRIBUTION = "Powered by Geoapify · © OpenStreetMap contributors"

# Result types that pinpoint a spot; anything broader is the centre of an area.
PRECISE_TYPES = {"amenity", "building"}
AREA_LABELS = {
    "street": "a street",
    "suburb": "a neighbourhood",
    "district": "a district",
    "postcode": "a postcode area",
    "city": "a city",
    "county": "a county",
    "state": "a region",
    "country": "a country",
}

ROUTE_MODES = {"walk": "walk", "bicycle": "bicycle", "drive": "drive", "transit": "transit"}
# Geoapify's transit uses official GTFS feeds where they exist and approximations elsewhere, and takes no
# departure time: its times are shown as approximate, never as a timetable.
DAY_ROUTE_MODES = ("walk", "drive")
COMPARE_MODES = ("walk", "bicycle", "transit", "drive")
MAX_ROUTE_POINTS = 25
LONG_ROUTE_M = 500_000  # Geoapify charges an extra credit per 500 km of route


def route_credits(waypoints: int) -> int:
    return max(1, waypoints - 1)


def configured() -> bool:
    return bool(settings.GEOAPIFY_API_KEY)


def _category(raw) -> str:
    cats = raw if isinstance(raw, list) else [raw] if raw else []
    text = " ".join(str(c) for c in cats)
    for needle, cat in (
        ("catering.cafe", "CAFE"),
        ("catering", "RESTAURANT"),
        ("accommodation", "ACCOMMODATION"),
        ("public_transport", "TRANSPORT"),
        ("airport", "TRANSPORT"),
        ("commercial.marketplace", "NIGHT_MARKET"),
        ("commercial", "SHOPPING"),
        ("entertainment", "ENTERTAINMENT"),
        ("leisure", "ENTERTAINMENT"),
        ("tourism", "ATTRACTION"),
        ("heritage", "ATTRACTION"),
        ("building.historic", "ATTRACTION"),
    ):
        if needle in text:
            return cat
    return "OTHER"


class GeoapifyPlacesProvider(PlacesProvider):
    name = "geoapify"

    @property
    def enabled(self) -> bool:  # type: ignore[override]
        return configured()

    def search(self, query, *, near=None, limit=8, user=None):
        query = query.strip()[:200]
        bias = f"proximity:{near[1]:.4f},{near[0]:.4f}" if near else None
        key = external.cache_key("geoapify-search", query.lower(), bias, limit)
        hit = external.cached(key)
        if hit is not None:
            return [PlaceResult(**r) for r in hit]
        params = {"text": query, "format": "json", "limit": limit, "lang": "en", "apiKey": settings.GEOAPIFY_API_KEY}
        if bias:
            params["bias"] = bias
        data = external.call("geoapify", "search", f"{API}/geocode/search", params, timeout=settings.GEOAPIFY_TIMEOUT_SECONDS, user=user, daily_limit=settings.GEOAPIFY_DAILY_LIMIT)
        results = []
        for r in data.get("results") or []:
            lat, lon = r.get("lat"), r.get("lon")
            if lat is None or lon is None:
                continue  # never invent coordinates
            rtype = r.get("result_type") or "unknown"
            name = r.get("name") or r.get("address_line1") or r.get("formatted") or ""
            if not name:
                continue
            results.append(
                PlaceResult(
                    external_id=str(r.get("place_id") or ""),
                    name=name[:160],
                    address=(r.get("formatted") or "")[:300],
                    latitude=round(float(lat), 6),
                    longitude=round(float(lon), 6),
                    category=_category(r.get("category") or r.get("categories")),
                    provider=self.name,
                    precise=rtype in PRECISE_TYPES,
                    result_type=rtype,
                    area_note="" if rtype in PRECISE_TYPES else f"This is the centre of {AREA_LABELS.get(rtype, 'an area')}, not an exact spot. Drag the pin to the right place.",
                )
            )
        external.store(key, "search", [r.as_dict() for r in results], timedelta(days=settings.SEARCH_CACHE_DAYS))
        return results


register("geoapify", GeoapifyPlacesProvider)


def route(points: list[tuple[Decimal, Decimal]], mode: str, *, user=None) -> dict:
    """A provider-generated route through ``points`` (lat, lng) in order.

    Returns distance (m), time (s), per-leg figures and a MultiLineString of [lng, lat] lines.
    Raises ProviderError when the provider fails; never estimates on its own.
    """
    mode = ROUTE_MODES.get(mode, "walk")
    pts = [(round(float(a), 6), round(float(b), 6)) for a, b in points][:MAX_ROUTE_POINTS]
    key = external.cache_key("geoapify-route-v2", mode, pts)
    hit = external.cached(key)
    if hit is not None:
        return {**hit, "cached": True}
    params = {"waypoints": "|".join(f"{lat},{lng}" for lat, lng in pts), "mode": mode, "apiKey": settings.GEOAPIFY_API_KEY}
    call = lambda p: external.call("geoapify", "route", f"{API}/routing", p, timeout=settings.GEOAPIFY_TIMEOUT_SECONDS, user=user, daily_limit=settings.GEOAPIFY_DAILY_LIMIT, credits=route_credits(len(pts)))  # noqa: E731
    approximate = False
    try:
        data = call(params)
    except external.ProviderLimit:
        raise
    except external.ProviderError:
        if mode != "transit":
            raise
        # Full transit routing needs a stop near both ends; Geoapify's approximated transit still follows
        # real lines from its data (it names them in the steps), without a timetable.
        data = call({**params, "mode": "approximated_transit"})
        approximate = True
    features = data.get("features") or []
    if not features:
        raise external.ProviderError("No route was found between these places.", "route_not_found")
    props = features[0].get("properties") or {}
    geom = features[0].get("geometry") or {}
    lines = geom.get("coordinates") if geom.get("type") == "MultiLineString" else [geom.get("coordinates")] if geom.get("type") == "LineString" else []
    if not lines or props.get("distance") is None or props.get("time") is None:
        raise external.ProviderError("The route service returned an incomplete route.", "route_invalid")
    external.charge("geoapify", "route-length", int(float(props["distance"]) // LONG_ROUTE_M), user=user)
    result = {
        "mode": mode,
        "distance_m": round(float(props["distance"])),
        "duration_s": round(float(props["time"])),
        "legs": [{"distance_m": round(float(leg.get("distance", 0))), "duration_s": round(float(leg.get("time", 0)))} for leg in props.get("legs") or []],
        "steps": _steps(props),
        "approximate": approximate or mode == "transit",
        "geometry": {"type": "MultiLineString", "coordinates": lines},
        "provider": "geoapify",
        "attribution": ATTRIBUTION,
    }
    external.store(key, "route", result, timedelta(days=settings.ROUTE_CACHE_DAYS))
    return {**result, "cached": False}


def _steps(props: dict) -> list[dict]:
    """The provider's own turn-by-turn text, kept short: rides as given, walking merged into one line."""
    out: list[dict] = []
    for leg in props.get("legs") or []:
        for st in leg.get("steps") or []:
            text = ((st.get("instruction") or {}).get("text") or "").strip()
            secs = float(st.get("time") or 0)
            ride = text.startswith(("Take the", "Transfer to take", "Board", "Ride"))
            if ride:
                out.append({"kind": "ride", "text": text[:200], "duration_s": round(secs), "distance_m": round(float(st.get("distance") or 0))})
            elif secs > 0:
                if out and out[-1]["kind"] == "walk":
                    out[-1]["duration_s"] += round(secs)
                    out[-1]["distance_m"] += round(float(st.get("distance") or 0))
                else:
                    out.append({"kind": "walk", "text": "", "duration_s": round(secs), "distance_m": round(float(st.get("distance") or 0))})
    return out[:16]


DETAILS_TTL = timedelta(days=14)


def place_details(external_id: str, *, user=None) -> dict | None:
    """Opening hours, website and timezone for a Geoapify place (OpenStreetMap data), cached for two weeks."""
    if not external_id:
        return None
    key = external.cache_key("geoapify-details", external_id)
    hit = external.cached(key)
    if hit is not None:
        return hit
    data = external.call(
        "geoapify", "details", "https://api.geoapify.com/v2/place-details", {"id": external_id, "apiKey": settings.GEOAPIFY_API_KEY},
        timeout=settings.GEOAPIFY_TIMEOUT_SECONDS, user=user, daily_limit=settings.GEOAPIFY_DAILY_LIMIT,
    )
    props = ((data.get("features") or [{}])[0] or {}).get("properties") or {}
    result = {
        "opening_hours": str(props.get("opening_hours") or "")[:500],
        "website": str(props.get("website") or "")[:600],
        "timezone": str((props.get("timezone") or {}).get("name") or ""),
    }
    external.store(key, "details", result, DETAILS_TTL)
    return result
