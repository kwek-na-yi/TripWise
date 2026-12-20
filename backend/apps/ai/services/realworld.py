"""Check an AI day plan against the real world: where places are, when they open, how long it takes to get between them.

Gemini proposes; this module verifies with providers and never fills gaps with guesses:

* **Places** named by the AI are looked up (Geoapify / OpenStreetMap) but not saved until the plan is applied.
* **Opening hours** come from OpenStreetMap via Geoapify place details (cached two weeks, with the check time).
  When there are none, or they can't be read, the plan says they could not be verified.
* **Travel** between consecutive stops comes from Geoapify routing: walking for short hops, public transport
  (with the provider's own line names) for longer ones. Times are approximate: no timetable is used.
* **Feasibility** lists, in plain words, why a plan may not work and what would help.

Provider calls are cached and counted against GEOAPIFY_DAILY_LIMIT; a plan only looks up its own places.
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode

from django.conf import settings
from django.db import connection
from django.db.models import Count
from django.utils import timezone

from apps.itinerary.engine import haversine_km
from apps.locations import external, geoapify, hours
from apps.locations.models import SavedLocation

from . import grounding

logger = logging.getLogger(__name__)

HOURS_SOURCE = "OpenStreetMap via Geoapify"
WALK_MAX_KM = 3.0  # beyond this straight-line distance, walking isn't offered
TRANSIT_MIN_KM = 0.8  # below this, public transport is rarely worth it
WALK_PREFERRED_MIN = 20  # walk if it takes no longer than this
NEAR_SAME_PLACE_KM = 0.3  # a provider match this close to a saved pin is the same place
FAR_APART_KM = 15
OWN_MESSAGES = ("Only ", "Closes at", "Opens at", "Closed on", "Not open")
MODE_LABEL = {"walk": "on foot", "transit": "by public transport", "drive": "by car"}


def _parallel(fn, args: list) -> list:
    """Run provider lookups side by side (each thread closes its own DB connection); in tests, one by one."""
    if settings.TESTING or len(args) < 2:
        return [fn(a) for a in args]

    def run(a):
        try:
            return fn(a)
        finally:
            connection.close()

    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(run, args))


# --- Places and hours ---------------------------------------------------------------------


def refresh_details(trip, locations: list[SavedLocation], *, user=None, centre=None) -> None:
    """Fetch opening hours and websites for saved places that haven't been checked in two weeks."""
    if not geoapify.configured():
        return
    stale_before = timezone.now() - geoapify.DETAILS_TTL
    todo = [loc for loc in locations if loc.details_checked_at is None or loc.details_checked_at < stale_before]

    def lookup(loc):
        ext = loc.external_place_id if loc.provider == "geoapify" else ""
        if not ext and loc.latitude is not None:
            # A place pinned by hand or from another source: find the provider's record for the same spot.
            m = grounding.match(trip, loc.name, user=user, centre=(float(loc.latitude), float(loc.longitude)))
            if m and haversine_km((m["latitude"], m["longitude"]), (float(loc.latitude), float(loc.longitude))) <= NEAR_SAME_PLACE_KM:
                ext = m["external_id"]
        try:
            return loc, (geoapify.place_details(ext, user=user) if ext else {})
        except external.ProviderError:
            return loc, None  # try again next time

    for loc, details in _parallel(lookup, todo):
        if details is None:
            continue
        loc.opening_hours = details.get("opening_hours", "")
        if details.get("website") and not loc.website:
            loc.website = details["website"]
        loc.details_checked_at = timezone.now()
        SavedLocation.objects.filter(pk=loc.pk).update(opening_hours=loc.opening_hours, website=loc.website, details_checked_at=loc.details_checked_at)


def ground_items(trip, items: list[dict], *, user=None, centre=None) -> None:
    """Attach the provider's record (with hours) to AI-named places that aren't saved yet. Nothing is saved."""
    todo = [i for i in items if not i.get("place_id") and i.get("place_name") and i["source"] != "existing"]

    def lookup(item):
        m = grounding.match(trip, item["place_name"], user=user, centre=centre)
        if m and m.get("external_id") and m.get("provider") == "geoapify":
            try:
                d = geoapify.place_details(m["external_id"], user=user) or {}
            except external.ProviderError:
                d = {}
            m = {**m, "opening_hours": d.get("opening_hours", ""), "website": d.get("website", ""), "checked_at": timezone.now().isoformat(timespec="minutes")}
        return item, m

    for item, m in _parallel(lookup, todo):
        item["place_geo"] = m


def _coords(item, locations) -> tuple[float, float] | None:
    loc = locations.get(item.get("place_id"))
    if loc is not None and loc.latitude is not None:
        return float(loc.latitude), float(loc.longitude)
    geo = item.get("place_geo")
    if geo and geo.get("latitude") is not None:
        return float(geo["latitude"]), float(geo["longitude"])
    return None


def _to_min(t: str | None) -> int | None:
    if not t:
        return None
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def check_hours(items: list[dict], locations: dict, day) -> None:
    for item in items:
        item["hours"] = None
        loc = locations.get(item.get("place_id"))
        geo = item.get("place_geo")
        if loc is None and not geo:
            continue  # a generic meal or free time: nothing to check
        spec = loc.opening_hours if loc is not None else geo.get("opening_hours", "")
        checked = loc.details_checked_at.isoformat(timespec="minutes") if loc is not None and loc.details_checked_at else (geo or {}).get("checked_at")
        start = _to_min(item.get("start_time"))
        result = hours.check_visit(spec, day.date, start, start + item["duration_minutes"]) if spec and start is not None else {"status": "unverified", "message": "", "today": ""}
        if result["status"] == "unverified":
            result["message"] = "Opening hours could not be verified. Please check with the venue before visiting."
        item["hours"] = {**result, "source": HOURS_SOURCE if result["status"] != "unverified" else "", "checked_at": checked if result["status"] != "unverified" else None, "raw": spec}
        if result["status"] in ("closed", "conflict") and item["source"] != "existing":
            item["computed"].append(result["message"])


# --- Travel between stops -----------------------------------------------------------------


def directions_url(a, b, mode: str) -> str:
    travelmode = {"walk": "walking", "transit": "transit", "drive": "driving"}.get(mode, "transit")
    return "https://www.google.com/maps/dir/?" + urlencode({"api": 1, "origin": f"{a[0]:.6f},{a[1]:.6f}", "destination": f"{b[0]:.6f},{b[1]:.6f}", "travelmode": travelmode})


def _route(args):
    a, b, mode, user = args
    try:
        r = geoapify.route([a, b], mode, user=user)
    except external.ProviderError:
        return None
    return {
        "mode": mode,
        "minutes": max(1, round(r["duration_s"] / 60)),
        "distance_km": round(r["distance_m"] / 1000, 1),
        "approximate": bool(r.get("approximate")),
        "steps": [{**s, "minutes": max(1, round(s["duration_s"] / 60))} for s in r.get("steps") or []] if mode == "transit" else [],
    }


def compute_legs(items: list[dict], locations: dict, *, user=None) -> None:
    """For each kept item with a location, how to get there from the previous located item (provider routes only).

    Items without a location (a generic "Lunch near Shilin") get no leg of their own; the journey is
    measured past them, and the time they take is subtracted from the gap available for travel.
    """
    for i in items:
        i["leg"] = None
    pairs = []
    legs = []
    last, last_end, busy_between = None, None, 0
    for item in (i for i in items if i["source"] == "existing" or i.get("accepted", True)):
        b = _coords(item, locations)
        start = _to_min(item.get("start_time"))
        end = start + item["duration_minutes"] if start is not None else None
        if not b:
            # A named sight we couldn't find on the map says so; a generic meal or break ("Lunch near Shilin") doesn't.
            if item.get("place_name") and item["kind"] == "ACTIVITY" and last is not None:
                item["leg"] = {"from": last["title"], "gap_minutes": None, "options": [], "best": None, "status": "no_location", "straight_km": None, "directions_url": ""}
            busy_between += item["duration_minutes"]
            continue
        if last is not None:
            a = _coords(last, locations)
            gap = start - last_end - busy_between if start is not None and last_end is not None else None
            leg = {"from": last["title"], "gap_minutes": gap, "options": [], "best": None, "status": "ok", "straight_km": None, "directions_url": "", "_a": a, "_b": b}
            item["leg"] = leg
            km = haversine_km(a, b)
            leg["straight_km"] = round(km, 1)
            if (last.get("place_id") and last.get("place_id") == item.get("place_id")) or km < 0.05:
                leg["status"] = "same_place"
            else:
                legs.append((item, leg))
                modes = (["walk"] if km <= WALK_MAX_KM else []) + (["transit"] if km >= TRANSIT_MIN_KM else [])
                pairs.extend((leg, (a, b, m, user)) for m in modes)
        last, last_end, busy_between = item, end, 0
    results = _parallel(_route, [args for _, args in pairs]) if geoapify.configured() else [None] * len(pairs)
    for (leg, _), r in zip(pairs, results):
        if r:
            leg["options"].append(r)
    for item, leg in legs:
        a, b = leg.pop("_a"), leg.pop("_b")
        opts = {o["mode"]: o for o in leg["options"]}
        if not opts:
            leg["status"] = "unavailable"
            leg["directions_url"] = directions_url(a, b, "transit")
            continue
        walk, transit = opts.get("walk"), opts.get("transit")
        best = walk if walk and (walk["minutes"] <= WALK_PREFERRED_MIN or not transit or transit["minutes"] >= walk["minutes"]) else transit or walk
        leg["best"] = best["mode"]
        leg["directions_url"] = directions_url(a, b, best["mode"])
        if leg["gap_minutes"] is not None and best["minutes"] > max(leg["gap_minutes"], 0) and item["source"] != "existing":
            item["computed"].append(
                f"Only {max(leg['gap_minutes'], 0)} min to get here from “{leg['from']}”, but it takes about {best['minutes']} min {MODE_LABEL[best['mode']]}."
            )
    for item in items:
        if item["leg"]:
            item["leg"].pop("_a", None)
            item["leg"].pop("_b", None)


# --- Feasibility --------------------------------------------------------------------------


def feasibility(items: list[dict], locations: dict, prefs: dict, analysis: dict) -> dict:
    """Why this plan may not work for the day, and what would help, in plain words."""
    reasons: list[dict] = []
    suggestions: list[dict] = []
    kept = [i for i in items if i["source"] == "existing" or i.get("accepted", True)]
    start_pref, end_pref = _to_min(prefs.get("start_time")), _to_min(prefs.get("end_time"))

    for i in kept:
        for msg in i.get("computed", []):
            if msg.startswith("Only "):
                reasons.append({"code": "travel", "text": f"{i['title']}: {msg}"})
            elif msg.startswith("Overlaps"):
                reasons.append({"code": "overlap", "text": f"{i['title']} {msg[0].lower()}{msg[1:]}."})
            elif msg.startswith("Ends after"):
                reasons.append({"code": "late", "text": f"{i['title']} {msg[0].lower()}{msg[1:]}."})
        h = i.get("hours") or {}
        if h.get("status") == "closed":
            reasons.append({"code": "closed", "text": f"{i['title']}: {h['message']}", "place_id": i.get("place_id")})
        elif h.get("status") == "conflict":
            reasons.append({"code": "hours", "text": f"{i['title']}: {h['message']}", "place_id": i.get("place_id")})

    selected = analysis.get("selected_place_ids") or []
    for miss in analysis.get("not_included") or []:
        reasons.append({"code": "not_included", "text": f"{miss['name']} isn't in the plan: {miss['reason']}", "place_id": miss["place_id"]})

    # Too much for the hours available, using members' usual visit times where they gave them.
    sel_locs = [locations[p] for p in selected if p in locations]
    if sel_locs and start_pref is not None and end_pref is not None:
        need = sum(loc.estimated_duration_minutes or 90 for loc in sel_locs) + (120 if prefs.get("include_meals", True) else 0) + 20 * max(0, len(sel_locs) - 1)
        have = end_pref - start_pref
        if need > have:
            reasons.insert(0, {"code": "too_many", "text": f"You picked {len(sel_locs)} places. With visits, meals and getting around that's roughly {need // 60}h {need % 60}m, but the day is {have // 60}h {have % 60}m long."})

    # Far apart (straight line), between the selected places.
    located = [(loc, (float(loc.latitude), float(loc.longitude))) for loc in sel_locs if loc.latitude is not None]
    far = max(((haversine_km(a[1], b[1]), a[0], b[0]) for k, a in enumerate(located) for b in located[k + 1:]), default=None, key=lambda x: x[0])
    if far and far[0] > FAR_APART_KM:
        reasons.append({"code": "far", "text": f"{far[1].name} and {far[2].name} are about {round(far[0])} km apart in a straight line, so a lot of the day would go on travel.", "place_id": far[2].id})

    codes = {r["code"] for r in reasons}
    if codes & {"too_many", "travel", "late", "overlap", "not_included"} and start_pref is not None and start_pref > 7 * 60:
        suggestions.append({"action": "start_earlier", "text": "Start an hour earlier"})
    if codes & {"too_many", "travel", "late", "overlap"} and prefs.get("pace") != "relaxed":
        suggestions.append({"action": "pace:relaxed", "text": "Try a relaxed pace with fewer stops"})
    for r in reasons:
        if r["code"] in ("closed", "far", "not_included") and r.get("place_id") in selected:
            name = locations[r["place_id"]].name if r["place_id"] in locations else "this place"
            why = "it's closed that day" if r["code"] == "closed" else "it's far from the rest" if r["code"] == "far" else "it didn't fit"
            suggestions.append({"action": f"drop:{r['place_id']}", "text": f"Leave out {name} ({why}) and plan it on another day"})
    # The selected place behind most of the tight connections (to it and from it) is the one to move.
    blame: dict[int, int] = {}
    by_title = {i["title"]: i for i in kept}
    for i in kept:
        if any(m.startswith("Only ") for m in i.get("computed", [])):
            for pid in (i.get("place_id"), (by_title.get((i.get("leg") or {}).get("from")) or {}).get("place_id")):
                if pid in selected:
                    blame[pid] = blame.get(pid, 0) + 1
    if blame:
        worst = max(blame, key=lambda pid: (blame[pid], -selected.index(pid)))
        if blame[worst] >= 2 or len(blame) == 1:
            if not any(sg["action"] == f"drop:{worst}" for sg in suggestions):
                suggestions.append({"action": f"drop:{worst}", "text": f"Leave out {locations[worst].name} (the longest trips are to and from it) and plan it on another day"})
    if codes & {"too_many"} and len(sel_locs) > 2:
        least = min(sel_locs, key=lambda loc: (getattr(loc, "keen", 0) or 0, -(loc.estimated_duration_minutes or 90)))
        if not any(s["action"] == f"drop:{least.id}" for s in suggestions):
            suggestions.append({"action": f"drop:{least.id}", "text": f"Leave out {least.name}, the least-voted pick, for another day"})

    for text in (analysis.get("model_reasons") or [])[:3]:
        if text and not any(text.lower()[:40] in r["text"].lower() for r in reasons):
            reasons.append({"code": "ai", "text": text})
    for text in (analysis.get("model_suggestions") or [])[:3]:
        if text:
            suggestions.append({"action": "", "text": text})

    serious = {"too_many", "travel", "closed", "hours", "overlap", "not_included", "late"}
    return {"fits": not (codes & serious), "reasons": reasons[:10], "suggestions": suggestions[:6]}


def trip_locations(trip) -> dict:
    return {loc.id: loc for loc in SavedLocation.objects.filter(trip=trip).annotate(keen=Count("votes", distinct=True))}


def enrich(items: list[dict], *, trip, day, prefs: dict, analysis: dict, user=None, locations: dict | None = None) -> dict:
    """Ground, check hours, compute travel legs, then the feasibility summary. Returns the summary."""
    locations = locations if locations is not None else trip_locations(trip)
    for i in items:  # drop this module's earlier findings (e.g. on a plan restored by undo) before checking again
        i["computed"] = [m for m in i.get("computed", []) if not m.startswith(OWN_MESSAGES)]
    centre = grounding.trip_centre(trip) if any(not i.get("place_id") and i.get("place_name") for i in items) else None
    used = [locations[i["place_id"]] for i in items if i.get("place_id") in locations]
    used += [locations[p] for p in analysis.get("selected_place_ids") or [] if p in locations]
    try:
        refresh_details(trip, list({loc.id: loc for loc in used}.values()), user=user, centre=centre)
        ground_items(trip, items, user=user, centre=centre)
        check_hours(items, locations, day)
        compute_legs(items, locations, user=user)
    except external.ProviderLimit:
        analysis["provider_note"] = "TripWise has used today's map-data allowance, so some travel times and opening hours couldn't be checked."
    except Exception:  # noqa: BLE001 - verification is best effort; the plan itself is still shown
        logger.exception("Real-world checks failed for plan items")
        analysis["provider_note"] = "Travel times and opening hours couldn't be checked just now."
    return feasibility(items, locations, prefs, analysis)


def hours_today_for_prompt(loc: SavedLocation, day) -> str | None:
    """Opening hours for the prompt, only when verified and readable."""
    if not loc.opening_hours:
        return None
    w = hours.windows_on(loc.opening_hours, day.date)
    if w is None:
        return None
    if not w:
        return "closed"
    return ", ".join(f"{s // 60:02d}:{s % 60:02d}-{(e // 60) % 24:02d}:{e % 60:02d}" for s, e in w)


def travel_for_prompt(locs: list[SavedLocation]) -> list[dict]:
    """Straight-line distances between the chosen places (computed here, labelled as such)."""
    pts = [(loc, (float(loc.latitude), float(loc.longitude))) for loc in locs if loc.latitude is not None]
    out = []
    for k, (la, a) in enumerate(pts):
        for lb, b in pts[k + 1:]:
            out.append({"between": [la.id, lb.id], "straight_line_km": round(haversine_km(a, b), 1)})
    return out[:45]

