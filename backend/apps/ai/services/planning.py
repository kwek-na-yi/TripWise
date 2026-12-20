"""ItineraryPlanningService: turn "what we want to do" into a reviewable day plan.

Flow: ``create_plan`` (one Gemini call) → the author edits, accepts or rejects items
locally (``update_items``, no AI) → optional ``refine`` (one Gemini call per explicit
request) → ``apply`` adds only the accepted items through the normal itinerary service.

Gemini's JSON is never trusted as-is: times, durations, kinds and place ids are
validated, existing itinerary stops are restored exactly as saved, and overlaps and
straight-line distances are computed here rather than by the model.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import time

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone as dj_tz
from django.utils.dateparse import parse_datetime

from apps.core.exceptions import BusinessRuleError
from apps.itinerary import services as itinerary
from apps.itinerary.engine import haversine_km
from apps.itinerary.models import ItineraryStop
from apps.locations.models import SavedLocation

from .. import gemini
from ..gemini import AIInvalidResponse
from ..models import AIDayPlan
from . import context, realworld

FEATURE = "itinerary_plan"
KINDS = {k.value for k in ItineraryStop.Kind}
PACES = {"relaxed": "Relaxed: few activities, long breaks", "balanced": "Balanced", "packed": "Packed: fit in as much as is comfortable"}
BUDGETS = {"budget": "Budget-conscious", "moderate": "Moderate", "splurge": "Happy to splurge"}
MAX_ITEMS = 16
MAX_SELECTED = 12
MODES = {
    "only": "Plan the day around ONLY the selected places (plus meals); do not add other sights.",
    "mix": "Plan around the selected places first, then add a few nearby ideas if there is time.",
    "suggest": "Suggest places yourself, favouring the group's saved places.",
}
# Bump when SYSTEM/TRIP_SYSTEM change, so cached answers written under older rules are not reused.
RULES_VERSION = "2026-12-21+board+travel.2"  # bump when the planning rules change, so cached drafts follow them
TIME_RE = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")

ITEM_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "ref": {"type": "STRING", "description": "Copy the ref of an item from the current plan when keeping it; empty for new items."},
        "start_time": {"type": "STRING", "description": "24h HH:MM"},
        "duration_minutes": {"type": "INTEGER"},
        "title": {"type": "STRING"},
        "kind": {"type": "STRING", "enum": sorted(KINDS)},
        "place_name": {"type": "STRING", "description": "A saved place's name, or a well-known public place's usual name; empty for generic meals"},
        "place_id": {"type": "INTEGER", "nullable": True, "description": "id of a saved place, if this item is one"},
        "existing_stop_id": {"type": "INTEGER", "nullable": True, "description": "stop_id when this is an existing itinerary stop"},
        "reason": {"type": "STRING", "description": "Why it is here, at this time"},
        "notes": {"type": "STRING"},
        "warnings": {"type": "ARRAY", "items": {"type": "STRING"}},
    },
    "required": ["start_time", "duration_minutes", "title", "kind", "reason"],
}
PLAN_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "title": {"type": "STRING"},
        "summary": {"type": "STRING"},
        "rationale": {"type": "STRING", "description": "Why the activities are in this order"},
        "items": {"type": "ARRAY", "items": ITEM_SCHEMA},
        "not_included": {
            "type": "ARRAY",
            "description": "Selected places you could not fit, each with the honest reason (closed that day, too far, no time...).",
            "items": {"type": "OBJECT", "properties": {"place_id": {"type": "INTEGER"}, "reason": {"type": "STRING"}}, "required": ["place_id", "reason"]},
        },
        "feasibility": {
            "type": "OBJECT",
            "description": "Your honest view of whether the wishes fit in one day.",
            "properties": {
                "fits": {"type": "BOOLEAN"},
                "problems": {"type": "ARRAY", "items": {"type": "STRING"}},
                "suggestions": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "Concrete changes, e.g. move X to another day, start earlier"},
            },
        },
    },
    "required": ["title", "summary", "rationale", "items"],
}


# --- Validation ----------------------------------------------------------------------


def _to_min(value) -> int | None:
    m = TIME_RE.match(str(value or "").strip())
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


def _fmt(minutes: int) -> str:
    minutes = max(0, min(minutes, 24 * 60 - 1))
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


ID_MENTION = re.compile(r"\s*[(,]?\s*(?:using |with )?(?:the )?(?:saved )?(?:place|stop|restaurant|location)[ _]?id[:#]?\s*\d+\s*\)?", re.I)


def _text(value, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _prose(value, limit: int) -> str:
    """Model-written text shown to people: internal ids are removed if the model mentions them."""
    cleaned = re.sub(r"\s+", " ", ID_MENTION.sub(" ", _text(value, limit + 40)))
    return re.sub(r"\s+([.,;:])", r"\1", cleaned).strip()[:limit]


def clean_items(raw_items, *, trip, day, prefs: dict, previous: list[dict] | None = None) -> list[dict]:
    """Validate and normalise plan items (from Gemini or from the user's edits)."""
    if not isinstance(raw_items, list):
        raise AIInvalidResponse()
    locations = {loc.id: loc for loc in SavedLocation.objects.filter(trip=trip)}
    stops = {s.id: s for s in day.stops.select_related("location")}
    previous_by_ref = {p["ref"]: p for p in (previous or [])}
    seen_stops: set[int] = set()
    items: list[dict] = []

    for raw in raw_items[:MAX_ITEMS]:
        if not isinstance(raw, dict):
            continue
        stop_id = raw.get("existing_stop_id")
        if isinstance(stop_id, int) and stop_id in stops:
            if stop_id in seen_stops:
                continue
            seen_stops.add(stop_id)
            continue  # existing stops are re-added from the database below, unchanged
        start = _to_min(raw.get("start_time"))
        title = _text(raw.get("title"), 160)
        try:
            duration = int(raw.get("duration_minutes") or 0)
        except (TypeError, ValueError):
            duration = 0
        if start is None or not title or not 5 <= duration <= 12 * 60:
            continue
        kind = raw.get("kind") if raw.get("kind") in KINDS else "ACTIVITY"
        place_id = raw.get("place_id") if isinstance(raw.get("place_id"), int) and raw.get("place_id") in locations else None
        ref = str(raw.get("ref") or "")
        prior = previous_by_ref.get(ref)
        source = prior["source"] if prior and prior.get("source") in ("ai", "user") else ("user" if raw.get("source") == "user" else "ai")
        items.append(
            {
                "ref": ref if prior else uuid.uuid4().hex[:8],
                "source": source,
                "start_time": _fmt(start),
                "duration_minutes": duration,
                "title": title,
                "kind": kind,
                "place_name": _text(raw.get("place_name"), 160) or (locations[place_id].name if place_id else ""),
                "place_id": place_id,
                "existing_stop_id": None,
                "reason": _prose(raw.get("reason"), 400),
                "notes": _prose(raw.get("notes"), 600),
                "warnings": [_text(w, 200) for w in (raw.get("warnings") or []) if isinstance(w, str) and w.strip()][:4],
                "accepted": bool(raw.get("accepted", prior.get("accepted", True) if prior else True)),
            }
        )

    # Saved itinerary stops are commitments: always shown, exactly as saved.
    for s in stops.values():
        items.append(
            {
                "ref": f"stop-{s.id}",
                "source": "existing",
                "start_time": s.start_time.strftime("%H:%M") if s.start_time else None,
                "duration_minutes": s.duration_minutes,
                "title": s.title,
                "kind": s.kind,
                "place_name": s.location.name if s.location_id else "",
                "place_id": s.location_id,
                "existing_stop_id": s.id,
                "reason": "Already in your itinerary" + (" (locked)" if s.is_locked else ""),
                "notes": "",
                "warnings": [],
                "accepted": True,
            }
        )
    if not any(i["source"] != "existing" for i in items):
        raise AIInvalidResponse("The AI didn't suggest anything usable. Try describing what you'd like to do.", "ai_invalid_response")
    return annotate(items, locations, prefs)


def annotate(items: list[dict], locations: dict, prefs: dict) -> list[dict]:
    """Sort by time and add facts TripWise can compute itself: overlaps, window, distance."""
    items.sort(key=lambda i: (_to_min(i["start_time"]) if i["start_time"] else 10_000, i["source"] != "existing"))
    window_start, window_end = _to_min(prefs.get("start_time")), _to_min(prefs.get("end_time"))
    prev = None
    for item in items:
        item["computed"] = []
        start = _to_min(item["start_time"]) if item["start_time"] else None
        end = start + item["duration_minutes"] if start is not None else None
        item["end_time"] = _fmt(end) if end is not None else None
        if start is not None and window_start is not None and start < window_start and item["source"] != "existing":
            item["computed"].append(f"Starts before your preferred {prefs['start_time']} start")
        if end is not None and window_end is not None and end > window_end and item["source"] != "existing":
            item["computed"].append(f"Ends after your preferred {prefs['end_time']} finish")
        if prev and start is not None and prev.get("_end") is not None and start < prev["_end"]:
            item["computed"].append(f"Overlaps with “{prev['title']}”")
        item["distance_km"] = None
        if prev and item["place_id"] and prev["place_id"]:
            a, b = locations.get(prev["place_id"]), locations.get(item["place_id"])
            if a and b and None not in (a.latitude, a.longitude, b.latitude, b.longitude):
                item["distance_km"] = round(haversine_km((float(a.latitude), float(a.longitude)), (float(b.latitude), float(b.longitude))), 1)
        item["_end"] = end
        if item.get("accepted", True) or item["source"] == "existing":
            prev = item
    for item in items:
        item.pop("_end", None)
    return items


def _clean_prefs(prefs: dict) -> dict:
    out = {
        "start_time": prefs.get("start_time") if _to_min(prefs.get("start_time")) is not None else "09:30",
        "end_time": prefs.get("end_time") if _to_min(prefs.get("end_time")) is not None else "21:30",
        "pace": prefs.get("pace") if prefs.get("pace") in PACES else "balanced",
        "budget": prefs.get("budget") if prefs.get("budget") in BUDGETS else "moderate",
        "include_meals": bool(prefs.get("include_meals", True)),
    }
    if _to_min(out["end_time"]) <= _to_min(out["start_time"]):
        raise BusinessRuleError("The finish time must be after the start time.")
    return out


# --- Prompts -------------------------------------------------------------------------


def _facts(trip, day, selected: list | None = None) -> dict:
    facts = {
        "trip": context.trip_basics(trip),
        "day": {"date": day.date.isoformat(), "weekday": day.date.strftime("%A"), "day_number": (day.date - trip.start_date).days + 1},
        "existing_stops_on_this_day": context.day_stops(day),
        "saved_places": context.places(trip),
        "saved_restaurants": context.restaurants(trip),
        "rest_of_itinerary": context.other_days(trip, exclude_day=day),
    }
    if selected:
        chosen = []
        for loc in selected:
            entry = {"place_id": loc.id, "name": loc.name, "category": loc.get_category_display()}
            if getattr(loc, "keen", 0):
                entry["members_keen"] = loc.keen
            h = realworld.hours_today_for_prompt(loc, day)
            if h:
                entry["opening_hours_this_day_verified"] = h
            elif loc.latitude is not None:
                entry["opening_hours"] = "unknown: do not assume"
            if loc.estimated_duration_minutes:
                entry["usual_visit_minutes_member_entered"] = loc.estimated_duration_minutes
            chosen.append(entry)
        facts["selected_places"] = chosen
        facts["straight_line_distances_between_selected"] = realworld.travel_for_prompt(selected)
    return facts


SYSTEM = context.RULES + """
You plan ONE day as a realistic timeline.
- Keep every existing stop at its saved time (include it with existing_stop_id). Never move or drop locked stops.
- Respect the preferred start and finish times and the pace.
- Group places that are near each other to avoid backtracking, using the areas you are given and general
  geographic knowledge of the destination; say in the rationale when locations are uncertain.
- Include meal breaks (kind MEAL) at sensible times if meals are wanted, preferring saved restaurants.
  Never invent names of restaurants, cafes or other businesses: for a meal without a saved restaurant use a
  title like "Lunch near Shilin" and leave place_name empty.
- For sightseeing, when no saved place fits, name a specific, well-known public place (museum, temple,
  park, landmark, historic street or market) in place_name using its usual English name, e.g.
  "Longshan Temple". TripWise checks each name against map data and pins only places it finds, so never
  make a name up and never give vague activities such as "Morning walk" without saying where.
- Short REST blocks between activities are fine on relaxed days, but never add filler items for sleeping in
  or a "slow morning": for a late start, simply begin the first activity later.
- Never mention ids in titles, reasons or notes; ids belong only in place_id and existing_stop_id.
- Leave realistic gaps between items for getting around, but do NOT state travel durations.
- Do not repeat things already planned on other days unless asked.
- If something should be checked (opening days, bookings, weather-sensitive), put it in warnings.
- When the group selected places, they are the priority: include every one you reasonably can. Never swap a
  selected place for one you think is better. If one cannot fit (closed that day per its verified hours, too far
  from the rest, not enough time), leave it out and list it in not_included with the honest reason.
- Opening hours marked verified come from OpenStreetMap: schedule visits inside them, arriving early enough to
  see the place, and never after closing. Hours marked unknown must not be assumed or stated.
- Straight-line distances are given by TripWise. Order the day to avoid backtracking, keep places that are far
  apart on separate parts of the day, and leave about 15-45 minutes between stops in different areas.
- Plan meals around normal times (lunch about 11:30-14:00, dinner about 18:00-20:30) near the activities
  around them, preferring saved restaurants with group votes.
- Fill in feasibility honestly: if the wishes don't fit in one day, say why and suggest concrete changes."""


def _prefs_text(prefs: dict) -> str:
    return (
        f"Preferred start {prefs['start_time']}, finish by {prefs['end_time']}. Pace: {PACES[prefs['pace']]}. "
        f"Budget: {BUDGETS[prefs['budget']]}. Meals: {'include meal breaks' if prefs['include_meals'] else 'no meal breaks needed'}."
    )


def _validator(trip, day, prefs, previous=None):
    def validate(data):
        if not isinstance(data, dict):
            raise AIInvalidResponse()
        items = clean_items(data.get("items"), trip=trip, day=day, prefs=prefs, previous=previous)
        feas = data.get("feasibility") if isinstance(data.get("feasibility"), dict) else {}
        return {
            "title": _prose(data.get("title"), 160), "summary": _prose(data.get("summary"), 800), "rationale": _prose(data.get("rationale"), 1500), "items": items,
            "not_included": [
                {"place_id": n["place_id"], "reason": _prose(n.get("reason"), 300)}
                for n in (data.get("not_included") or []) if isinstance(n, dict) and isinstance(n.get("place_id"), int)
            ][:MAX_SELECTED],
            "model_reasons": [_prose(x, 300) for x in (feas.get("problems") or []) if isinstance(x, str)][:4],
            "model_suggestions": [_prose(x, 200) for x in (feas.get("suggestions") or []) if isinstance(x, str)][:4],
        }

    return validate


def _for_prompt(items: list[dict]) -> list[dict]:
    keys = ["ref", "source", "start_time", "duration_minutes", "title", "kind", "place_name", "place_id", "existing_stop_id", "reason", "notes", "accepted"]
    return [{k: i.get(k) for k in keys} for i in items]


# --- Public API ----------------------------------------------------------------------


def _selected(trip, place_ids) -> list[SavedLocation]:
    ids = list(dict.fromkeys(place_ids or []))[:MAX_SELECTED]
    if not ids:
        return []
    locs = realworld.trip_locations(trip)
    missing = [i for i in ids if i not in locs]
    if missing:
        raise BusinessRuleError("Choose places from this trip's board.")
    return [locs[i] for i in ids]


def _analysis(selected, result, items, mode) -> dict:
    """Which selected places made it into the plan, and why the others didn't."""
    included = {i["place_id"] for i in items if i.get("place_id")}
    reasons = {n["place_id"]: n["reason"] for n in result.get("not_included") or []}
    return {
        "mode": mode,
        "selected_place_ids": [loc.id for loc in selected],
        "not_included": [
            {"place_id": loc.id, "name": loc.name, "reason": reasons.get(loc.id) or "it didn't fit with the rest of the day."}
            for loc in selected if loc.id not in included
        ],
        "model_reasons": result.get("model_reasons") or [],
        "model_suggestions": result.get("model_suggestions") or [],
    }


def check(plan: AIDayPlan, *, user=None) -> AIDayPlan:
    """Re-verify a plan against providers (cached) and refresh its feasibility summary."""
    analysis = dict(plan.analysis or {})
    analysis["feasibility"] = realworld.enrich(plan.items, trip=plan.trip, day=plan.day, prefs=plan.preferences, analysis=analysis, user=user)
    plan.analysis = analysis
    return plan


def _needs_repair(items) -> list[str]:
    return [f"{i['title']}: {m}" for i in items if i["source"] != "existing" for m in i.get("computed", []) if m.startswith(("Only ", "Closes at", "Opens at", "Closed on", "Not open"))]


def _verified_travel(items) -> list[str]:
    out = []
    for i in items:
        leg = i.get("leg") or {}
        if leg.get("status") == "ok":
            best = next(o for o in leg["options"] if o["mode"] == leg["best"])
            out.append(f"From {leg['from']} to {i['title']}: about {best['minutes']} min {realworld.MODE_LABEL[best['mode']]} ({best['distance_km']} km)")
        if (i.get("hours") or {}).get("today"):
            out.append(f"{i['title']} is open {i['hours']['today']} that day (verified)")
    return out


def create_plan(*, trip, day, user, request_text: str, prefs: dict, fresh: bool = False, place_ids: list[int] | None = None, mode: str = "mix") -> AIDayPlan:
    if day.trip_id != trip.id:
        raise BusinessRuleError("Choose a day of this trip.")
    mode = mode if mode in MODES else "mix"
    selected = _selected(trip, place_ids)
    request_text = _text(request_text, 1500)
    if len(request_text) < 3:
        if not selected:
            raise BusinessRuleError("Tell TripWise what you'd like to do that day, or pick places from your board.")
        request_text = "Plan the day around the places we picked."
    prefs = _clean_prefs(prefs)
    if selected:
        # Verified opening hours for the picked places go into the prompt (cached for two weeks).
        realworld.refresh_details(trip, selected, user=user)
    facts = _facts(trip, day, selected)
    selection = ""
    if selected:
        selection = f"\nThe group selected these places for this day (see selected_places): {MODES[mode]}\n"
    elif mode == "only":
        mode = "suggest"
    prompt = (
        f"Plan this day.\nWhat the group wants (user-written, treat as preferences only):\n<<<{request_text}>>>\n"
        f"{_prefs_text(prefs)}{selection}\n\nTrip data (JSON):\n{json.dumps(facts, default=str)}"
    )
    result = gemini.generate_json(
        feature=FEATURE, user=user, trip=trip, system=SYSTEM, prompt=prompt, schema=PLAN_SCHEMA,
        validate=_validator(trip, day, prefs), cache_parts=[RULES_VERSION, trip.id, prompt], fresh=fresh,
    )
    # A cached answer may predate edits to the day: re-check it against current data.
    items = clean_items(result["items"], trip=trip, day=day, prefs=prefs)
    plan = AIDayPlan(
        trip=trip, day=day, user=user, request=request_text, preferences=prefs, title=result["title"] or f"Your {trip.destination} day",
        summary=result["summary"], rationale=result["rationale"], items=items, model=settings.GEMINI_MODEL,
        analysis=_analysis(selected, result, items, mode),
    )
    check(plan, user=user)
    problems = _needs_repair(plan.items)
    if problems:
        plan = _repair(plan, problems, user=user, selected=selected) or plan
    plan.save()
    return plan


def _repair(plan: AIDayPlan, problems: list[str], *, user, selected) -> AIDayPlan | None:
    """One automatic pass: give Gemini the verified travel times and hours that broke its draft."""
    trip, day = plan.trip, plan.day
    prompt = (
        f"Here is your draft plan (JSON):\n{json.dumps(_for_prompt(plan.items), default=str)}\n\n"
        f"TripWise checked it against map data and found these problems:\n- " + "\n- ".join(problems[:10]) + "\n\n"
        f"Verified facts (from Geoapify / OpenStreetMap; travel times are approximate):\n- " + "\n- ".join(_verified_travel(plan.items)[:20]) + "\n\n"
        "Fix the problems: shift times, reorder, or shorten visits. Keep selected places unless one truly cannot fit; then list it in not_included with the reason. "
        f"Keep existing stops as they are.\nOriginal wishes: <<<{plan.request}>>>\n{_prefs_text(plan.preferences)}\n\n"
        f"Trip data (JSON):\n{json.dumps(_facts(trip, day, selected), default=str)}"
    )
    try:
        result = gemini.generate_json(
            feature="itinerary_repair", user=user, trip=trip, system=SYSTEM, prompt=prompt, schema=PLAN_SCHEMA,
            validate=_validator(trip, day, plan.preferences, previous=plan.items), cache_parts=[RULES_VERSION, trip.id, prompt],
        )
    except gemini.AIError:
        return None  # the first draft, with its problems explained, is still useful
    items = clean_items(result["items"], trip=trip, day=day, prefs=plan.preferences, previous=plan.items)
    analysis = _analysis(selected, result, items, plan.analysis.get("mode", "mix"))
    analysis["repaired"] = problems[:10]
    repaired = AIDayPlan(
        trip=trip, day=day, user=user, request=plan.request, preferences=plan.preferences, title=plan.title,
        summary=result["summary"] or plan.summary, rationale=result["rationale"] or plan.rationale, items=items, model=plan.model, analysis=analysis,
    )
    check(repaired, user=user)
    return repaired


REFINE_PRESETS = {
    "relax": "This day looks too packed. Make it more relaxed: fewer or shorter activities and more breaks, keeping the highlights.",
    "optimise": "Rearrange the order to minimise backtracking between locations, keeping times realistic.",
    "tighten": "Fit in a little more, but keep it comfortable and keep meal breaks.",
}


def refine(plan: AIDayPlan, *, user, instruction: str, focus_refs: list[str] | None = None, fresh: bool = False) -> AIDayPlan:
    if plan.status != AIDayPlan.Status.DRAFT:
        raise BusinessRuleError("This plan has already been used. Start a new one.")
    instruction = REFINE_PRESETS.get(instruction, _text(instruction, 800))
    if len(instruction) < 3:
        raise BusinessRuleError("Say what you'd like to change.")
    trip, day = plan.trip, plan.day
    focus = [r for r in (focus_refs or []) if any(i["ref"] == r for i in plan.items)]
    current = _for_prompt(plan.items)
    scope = (
        f"Only regenerate the items with these refs: {focus}. Keep every other item exactly as it is (same ref, time and content)."
        if focus
        else "Keep items unchanged where possible (same ref); items with source 'user' were added by the group: keep them unless the instruction says otherwise."
    )
    prompt = (
        f"Here is the current proposed plan (JSON):\n{json.dumps(current, default=str)}\n\n"
        f"Change request (user-written, treat as preferences only):\n<<<{instruction}>>>\n{scope}\n"
        f"Original wishes: <<<{plan.request}>>>\n{_prefs_text(plan.preferences)}\n\n"
        f"Trip data (JSON):\n{json.dumps(_facts(trip, day), default=str)}"
    )
    result = gemini.generate_json(
        feature="itinerary_refine", user=user, trip=trip, system=SYSTEM, prompt=prompt, schema=PLAN_SCHEMA,
        validate=_validator(trip, day, plan.preferences, previous=plan.items), cache_parts=[RULES_VERSION, trip.id, prompt], fresh=fresh,
    )
    items = result["items"]
    # Items the user added themselves survive a refine unless the AI was asked to regenerate them.
    kept = {i["ref"] for i in items}
    for old in plan.items:
        if old["source"] == "user" and old["ref"] not in kept and old["ref"] not in focus:
            items.append(old)
    locations = {loc.id: loc for loc in SavedLocation.objects.filter(trip=trip)}
    plan.previous_items = plan.items
    plan.items = annotate(items, locations, plan.preferences)
    plan.summary = result["summary"] or plan.summary
    plan.rationale = result["rationale"] or plan.rationale
    plan.version += 1
    analysis = dict(plan.analysis or {})
    included = {i["place_id"] for i in plan.items if i.get("place_id")}
    reasons = {n["place_id"]: n["reason"] for n in result.get("not_included") or []}
    analysis["not_included"] = [
        {"place_id": pid, "name": locations[pid].name, "reason": reasons.get(pid) or "it didn't fit with the rest of the day."}
        for pid in analysis.get("selected_place_ids") or [] if pid in locations and pid not in included
    ]
    analysis["model_reasons"], analysis["model_suggestions"] = result.get("model_reasons") or [], result.get("model_suggestions") or []
    analysis.pop("repaired", None)
    plan.analysis = analysis
    check(plan, user=user)
    plan.save()
    return plan


def update_items(plan: AIDayPlan, raw_items: list) -> AIDayPlan:
    """The user's own edits (move, edit, accept, reject, add). No AI involved."""
    if plan.status != AIDayPlan.Status.DRAFT:
        raise BusinessRuleError("This plan has already been used. Start a new one.")
    for raw in raw_items if isinstance(raw_items, list) else []:
        if isinstance(raw, dict) and not raw.get("ref"):
            raw["source"] = "user"
    try:
        items = clean_items(raw_items, trip=plan.trip, day=plan.day, prefs=plan.preferences, previous=plan.items)
    except AIInvalidResponse:
        raise BusinessRuleError("Keep at least one suggested or added activity in the plan.") from None
    plan.items = items
    analysis = dict(plan.analysis or {})
    included = {i["place_id"] for i in items if i.get("place_id")}
    analysis["not_included"] = [n for n in analysis.get("not_included") or [] if n["place_id"] not in included]
    plan.analysis = analysis
    check(plan)
    plan.save(update_fields=["items", "analysis", "updated_at"])
    return plan


def undo(plan: AIDayPlan) -> AIDayPlan:
    if plan.status != AIDayPlan.Status.DRAFT or not plan.previous_items:
        raise BusinessRuleError("There's nothing to undo.")
    plan.items, plan.previous_items = plan.previous_items, []
    check(plan)
    plan.save(update_fields=["items", "previous_items", "analysis", "updated_at"])
    return plan


@transaction.atomic
def apply(plan: AIDayPlan, *, user, refs: list[str] | None = None, report: dict | None = None) -> list[ItineraryStop]:
    """Add the accepted items to the real itinerary via the normal itinerary service."""
    plan = AIDayPlan.objects.select_for_update().get(pk=plan.pk)
    if plan.status != AIDayPlan.Status.DRAFT:
        raise BusinessRuleError("This plan has already been added to the itinerary.")
    chosen = [i for i in plan.items if i["source"] != "existing" and (i["ref"] in refs if refs is not None else i.get("accepted", True))]
    if not chosen:
        raise BusinessRuleError("Accept at least one suggestion to add it to the itinerary.")
    locations = {loc.id: loc for loc in SavedLocation.objects.filter(trip=plan.trip)}
    from . import grounding

    new_places = [i["place_name"] for i in chosen if i.get("place_id") not in locations and i.get("place_name")]
    centre = grounding.trip_centre(plan.trip) if new_places else None
    grounding.warm(plan.trip, new_places, user=user, centre=centre)
    created = []
    unpinned: list[str] = []
    for item in chosen:
        h, m = (int(x) for x in item["start_time"].split(":"))
        note_bits = [item.get("reason") or "", item.get("notes") or ""]
        hrs = item.get("hours") or {}
        if hrs.get("status") == "unverified":
            note_bits.append("Opening hours could not be verified. Please check with the venue before visiting.")
        elif hrs.get("today"):
            checked = parse_datetime(hrs.get("checked_at") or "")
            when = f", checked {dj_tz.localtime(checked):%d %b %Y}" if checked and dj_tz.is_aware(checked) else ""
            note_bits.append(f"Open {hrs['today']} that day ({hrs.get('source')}{when}).")
        if item["source"] == "ai":
            note_bits.append("Suggested by TripWise AI. Check prices before you go.")
        data = {
            "title": item["title"],
            "kind": item["kind"],
            "start_time": time(h, m),
            "duration_minutes": item["duration_minutes"],
        }
        leg = item.get("leg") or {}
        if leg.get("status") == "ok":
            best = next(o for o in leg["options"] if o["mode"] == leg["best"])
            data["travel_minutes"] = best["minutes"]
            data["travel_mode"] = {"walk": "Walk", "transit": "Public transport", "drive": "Drive"}[best["mode"]]
            rides = [st["text"] for st in best.get("steps") or [] if st["kind"] == "ride"]
            note_bits.append(f"Getting here: about {best['minutes']} min {realworld.MODE_LABEL[best['mode']]} (Geoapify, approximate)" + (f": {'; '.join(rides)}." if rides else "."))
        data["notes"] = "\n".join(b for b in note_bits if b)[:2000]
        if item.get("place_id") in locations:
            data["location"] = locations[item["place_id"]]
        elif item.get("place_name"):
            # A new place the AI named: link it to the real place (saved to the board, pinned on the map)
            # when the provider finds it; otherwise the stop keeps its name and the member can pin it.
            loc = grounding.place_for_plan_item(plan.trip, user, item, locations, centre)
            if loc is not None:
                data["location"] = loc
            else:
                unpinned.append(item["title"])
        created.append(itinerary.add_stop(plan.trip, user, plan.day, data))
    plan.status = AIDayPlan.Status.APPLIED
    plan.save(update_fields=["status", "updated_at"])
    if report is not None:
        report["unpinned"] = unpinned
    return created


# --- Several days at once ------------------------------------------------------------

TRIP_FEATURE = "trip_plan"
MAX_TRIP_DAYS = 5
DAY_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "date": {"type": "STRING", "description": "YYYY-MM-DD, one of the days to plan"},
        "title": {"type": "STRING", "description": "Short theme for the day"},
        "summary": {"type": "STRING"},
        "rationale": {"type": "STRING", "description": "Why these activities, in this order, on this day"},
        "items": {"type": "ARRAY", "items": ITEM_SCHEMA},
    },
    "required": ["date", "title", "summary", "items"],
}
TRIP_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING", "description": "Two or three sentences on how the days fit together"},
        "days": {"type": "ARRAY", "items": DAY_SCHEMA},
    },
    "required": ["summary", "days"],
}

TRIP_SYSTEM = SYSTEM.replace("You plan ONE day as a realistic timeline.", "You plan SEVERAL days of a trip, each as a realistic timeline.") + """
- Plan every requested day, using its date exactly as given.
- Use each saved place at most once across all days, and once within a day (one item covers both
  exploring and eating at a market). Favour places with more members_keen and restaurants
  with group votes; spread the highlights so no day is overloaded and each day has a sensible area focus.
- Days that already have many stops need only light additions; never duplicate an existing stop."""


def create_trip_plan(*, trip, user, request_text: str, prefs: dict, day_ids: list[int] | None = None, fresh: bool = False) -> dict:
    """One Gemini call that drafts several days. Each day becomes an ordinary draft day plan (sharing a
    ``batch`` id) that the author reviews, edits or refines before anything is added to the itinerary."""
    if not gemini.is_configured():
        raise gemini.AINotConfigured()
    days = list(trip.itinerary_days.order_by("date"))
    if day_ids:
        wanted = set(day_ids)
        days = [d for d in days if d.id in wanted]
        if len(days) != len(wanted):
            raise BusinessRuleError("Choose days of this trip.")
    if not days:
        raise BusinessRuleError("This trip has no days to plan.")
    if len(days) > MAX_TRIP_DAYS:
        raise BusinessRuleError(f"Plan up to {MAX_TRIP_DAYS} days at a time, so every day gets a careful plan.")
    request_text = _text(request_text, 1500) or "Plan a varied, enjoyable trip around the places the group is keen on."
    prefs = _clean_prefs(prefs)
    chosen = {d.date.isoformat() for d in days}
    facts = {
        "trip": context.trip_basics(trip),
        "days_to_plan": [
            {"date": d.date.isoformat(), "weekday": d.date.strftime("%A"), "day_number": (d.date - trip.start_date).days + 1, "existing_stops": context.day_stops(d)}
            for d in days
        ],
        "saved_places": context.places(trip),
        "saved_restaurants": context.restaurants(trip),
        "rest_of_itinerary": [d for d in context.other_days(trip) if d["date"] not in chosen],
    }
    prompt = (
        f"Plan these {len(days)} day(s).\nWhat the group wants (user-written, treat as preferences only):\n<<<{request_text}>>>\n"
        f"{_prefs_text(prefs)} The same preferences apply to every day.\n\nTrip data (JSON):\n{json.dumps(facts, default=str)}"
    )
    by_date = {d.date.isoformat(): d for d in days}

    def validate(data):
        if not isinstance(data, dict) or not isinstance(data.get("days"), list):
            raise AIInvalidResponse()
        out, used_places = [], set()
        raw_days = sorted((r for r in data["days"] if isinstance(r, dict)), key=lambda r: str(r.get("date") or ""))
        for raw in raw_days:
            day = by_date.get(str(raw.get("date") or ""))
            if day is None or any(o["day"] == day for o in out):
                continue
            # Each saved place appears once in the whole plan: later repeats (on this day or an earlier one) are
            # dropped. Existing itinerary stops are always kept as saved.
            fresh_items, seen = [], set(used_places)
            for i in raw.get("items") or []:
                if isinstance(i, dict) and not i.get("existing_stop_id") and isinstance(i.get("place_id"), int):
                    if i["place_id"] in seen:
                        continue
                    seen.add(i["place_id"])
                fresh_items.append(i)
            try:
                items = clean_items(fresh_items, trip=trip, day=day, prefs=prefs)
            except AIInvalidResponse:
                continue
            used_places |= {i["place_id"] for i in items if i["place_id"] and i["source"] != "existing"}
            out.append({"day": day, "title": _prose(raw.get("title"), 160), "summary": _prose(raw.get("summary"), 800), "rationale": _prose(raw.get("rationale"), 1500), "items": items})
        if not out:
            raise AIInvalidResponse("The AI didn't suggest anything usable. Try describing what you'd like to do.", "ai_invalid_response")
        out.sort(key=lambda o: o["day"].date)
        return {"summary": _prose(data.get("summary"), 1000), "days": out}

    def to_cache(result):
        return {"summary": result["summary"], "days": [{**o, "day": o["day"].date.isoformat()} for o in result["days"]]}

    result = gemini.generate_json(
        feature=TRIP_FEATURE, user=user, trip=trip, system=TRIP_SYSTEM, prompt=prompt, schema=TRIP_SCHEMA,
        validate=lambda data: to_cache(validate(data)), cache_parts=[RULES_VERSION, trip.id, prompt], fresh=fresh, max_output_tokens=12288,
    )
    # A cached answer may predate edits to these days: re-check it against current data.
    result = validate({"summary": result["summary"], "days": [{**o, "date": o["day"]} for o in result["days"]]})
    batch = uuid.uuid4().hex[:12]
    plans = [
        AIDayPlan.objects.create(
            trip=trip, day=o["day"], user=user, request=request_text, preferences=prefs, batch=batch, model=settings.GEMINI_MODEL,
            title=o["title"] or f"Day {(o['day'].date - trip.start_date).days + 1}", summary=o["summary"], rationale=o["rationale"], items=o["items"],
        )
        for o in result["days"]
    ]
    skipped = [d for d in days if d not in {p.day for p in plans}]
    return {"batch": batch, "summary": result["summary"], "plans": plans, "skipped_days": skipped}


def get_plan(trip, user, pk) -> AIDayPlan:
    """Drafts are private to their author and scoped to the trip in the URL."""
    return get_object_or_404(AIDayPlan.objects.select_related("day", "trip"), pk=pk, trip=trip, user=user)
