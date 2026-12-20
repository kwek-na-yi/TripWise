"""Connect AI suggestions to real places, and move confirmed ones onto the board and into days.

Gemini only names and explains places. Everything factual about a place (its exact name, address,
coordinates and provider ID) comes from the places provider (Geoapify, OpenStreetMap data). A
suggestion is linked only when the provider returns a precise result whose name matches and that
lies near the trip. Otherwise it stays unlinked and is saved without a pin, for a member to place.
Nothing is invented, and nothing is saved until a member asks.
"""

from __future__ import annotations

import math
from concurrent.futures import ThreadPoolExecutor
from datetime import time

from django.conf import settings
from django.db import connection, transaction

from apps.core.exceptions import BusinessRuleError
from apps.itinerary import services as itinerary
from apps.itinerary.models import ItineraryDay
from apps.locations import external
from apps.locations.board import find_duplicate
from apps.locations.models import SavedLocation
from apps.locations.photos import names_match
from apps.locations.providers import get_places_provider

MAX_KM_FROM_TRIP = 60
CATEGORIES = {c.value for c in SavedLocation.Category}


def _km(a, b) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def trip_centre(trip):
    from apps.locations.views import _map_centre

    try:
        c = _map_centre(trip)
    except Exception:  # noqa: BLE001 - a missing centre only weakens the distance check
        return None
    return (float(c["latitude"]), float(c["longitude"])) if c else None


def match(trip, name: str, area: str = "", *, user=None, centre=None) -> dict | None:
    """The provider's record for this named place near the trip, or None. Never guesses."""
    provider = get_places_provider()
    name = (name or "").strip()
    if not provider.enabled or len(name) < 2:
        return None
    city = trip.destination.split(",")[0].strip()
    query = ", ".join(p for p in (name, area.strip(), city if city.lower() not in f"{name} {area}".lower() else "") if p)
    try:
        results = provider.search(query, near=centre, limit=5, user=user)
    except external.ProviderError:
        return None
    for r in results:
        if r.latitude is None or not r.precise or not names_match(name, r.name):
            continue
        if centre and _km(centre, (r.latitude, r.longitude)) > MAX_KM_FROM_TRIP:
            continue
        return {
            "name": r.name,
            "address": r.address,
            "latitude": r.latitude,
            "longitude": r.longitude,
            "external_id": r.external_id,
            "provider": r.provider,
            "category": r.category if r.category in CATEGORIES else "",
            "source": "OpenStreetMap via Geoapify" if r.provider == "geoapify" else r.provider,
        }
    return None


def warm(trip, names: list[str], *, user=None, centre=None) -> None:
    """Look several places up in parallel so the provider cache is warm before a sequential save."""
    names = [n for n in dict.fromkeys(n.strip() for n in names) if n]
    if len(names) < 2 or settings.TESTING:
        return

    def lookup(name):
        try:
            match(trip, name, "", user=user, centre=centre)
        finally:
            connection.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lookup, names))


def ground_ideas(trip, ideas: list[dict], *, user=None) -> list[dict]:
    """Attach the verified place (or None) to each idea, and whether it's already saved."""
    centre = trip_centre(trip)

    def lookup(idea):
        try:
            return match(trip, idea.get("title", ""), idea.get("area", ""), user=user, centre=centre)
        finally:
            connection.close()  # each worker thread has its own DB connection

    if len(ideas) > 1 and not settings.TESTING:
        with ThreadPoolExecutor(max_workers=4) as pool:
            places = list(pool.map(lookup, ideas))
    else:
        places = [match(trip, i.get("title", ""), i.get("area", ""), user=user, centre=centre) for i in ideas]
    out = []
    for idea, place in zip(ideas, places):
        dup = find_duplicate(
            trip,
            name=place["name"] if place else idea.get("title", ""),
            external_place_id=place["external_id"] if place else "",
            latitude=place["latitude"] if place else None,
            longitude=place["longitude"] if place else None,
        )
        out.append({**idea, "place": place, "saved_place_id": dup.id if dup else None})
    return out


_LOOKUP = object()


def _place_for(trip, user, *, title: str, area: str, category: str, why: str, duration: int | None, check: str, centre, place=_LOOKUP) -> tuple[SavedLocation, bool, bool]:
    """Find or create the saved place for a suggestion. Returns (place, created, pinned)."""
    if place is _LOOKUP:
        place = match(trip, title, area, user=user, centre=centre)
    existing = find_duplicate(
        trip,
        name=place["name"] if place else title,
        external_place_id=place["external_id"] if place else "",
        latitude=place["latitude"] if place else None,
        longitude=place["longitude"] if place else None,
    )
    if existing:
        return existing, False, existing.latitude is not None
    note = "Suggested by TripWise AI."
    if check:
        note += f" Check before going: {check}"
    fields = {
        "trip": trip,
        "name": (place["name"] if place else title)[:160],
        "category": category if category in CATEGORIES else (place or {}).get("category") or SavedLocation.Category.ATTRACTION,
        "description": why[:2000],
        "notes": note[:2000],
        "estimated_duration_minutes": duration if duration and 5 <= duration <= 720 else None,
        "added_by": user,
    }
    if place:
        fields.update(
            address=place["address"],
            latitude=round(place["latitude"], 6),
            longitude=round(place["longitude"], 6),
            external_place_id=place["external_id"][:255],
            provider=place["provider"],
            data_source=SavedLocation.DataSource.EXTERNAL,
            coordinate_source=SavedLocation.CoordinateSource.SEARCH,
        )
    else:
        fields["address"] = area[:300]
    return SavedLocation.objects.create(**fields), True, bool(place)


@transaction.atomic
def save_idea(trip, user, idea: dict, *, day: ItineraryDay | None = None, start_time: time | None = None) -> dict:
    """Put a suggestion on the board and, if a day is given, into that day. Safe to repeat: an
    existing matching place is reused and a day never gets the same place twice."""
    from apps.trips.models import Trip

    Trip.objects.select_for_update().filter(pk=trip.pk).first()  # serialise concurrent clicks
    title = (idea.get("title") or "").strip()[:160]
    if not title:
        raise BusinessRuleError("This suggestion has no name to save.")
    loc, created, pinned = _place_for(
        trip, user,
        title=title, area=(idea.get("area") or "").strip(), category=idea.get("category") or "",
        why=(idea.get("why") or "").strip(), duration=idea.get("duration_minutes"), check=(idea.get("check") or "").strip(),
        centre=trip_centre(trip),
    )
    stop, stop_created = None, False
    if day is not None:
        stop = day.stops.filter(location=loc).first()
        if stop is None:
            data = {"location": loc, "title": loc.name, "kind": "ACTIVITY"}
            if start_time:
                data["start_time"] = start_time
            if loc.estimated_duration_minutes:
                data["duration_minutes"] = loc.estimated_duration_minutes
            stop = itinerary.add_stop(trip, user, day, data)
            stop_created = True
    return {"place": loc, "created": created, "pinned": pinned, "stop": stop, "stop_created": stop_created}


def place_for_plan_item(trip, user, item: dict, locations: dict, centre) -> SavedLocation | None:
    """For an AI plan item without a saved place: the verified place it names, saved to the trip.
    None when the item isn't a specific findable place (e.g. "Lunch nearby")."""
    name = (item.get("place_name") or "").strip()
    if not name:
        return None
    place = match(trip, name, "", user=user, centre=centre)
    if not place:
        return None
    loc, _, _ = _place_for(
        trip, user, title=place["name"], area="", category="", why=(item.get("reason") or "").strip(),
        duration=item.get("duration_minutes"), check="", centre=centre, place=place,
    )
    locations[loc.id] = loc
    return loc
