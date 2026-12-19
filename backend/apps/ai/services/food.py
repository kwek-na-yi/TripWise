"""FoodRecommendationService: help the group decide where and what to eat."""

from __future__ import annotations

import json

from apps.restaurants.models import Restaurant

from .. import gemini
from ..gemini import AIInvalidResponse
from . import context
from .planning import _text

FEATURE = "food_ideas"

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "intro": {"type": "STRING"},
        "picks": {
            "type": "ARRAY",
            "description": "Choices among the group's SAVED restaurants",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "restaurant_id": {"type": "INTEGER"},
                    "why": {"type": "STRING"},
                    "fits_when": {"type": "STRING", "description": "Which meal or point in the itinerary it suits"},
                },
                "required": ["restaurant_id", "why"],
            },
        },
        "ideas": {
            "type": "ARRAY",
            "description": "General local dishes or food experiences worth trying (no specific claims about venues)",
            "items": {"type": "OBJECT", "properties": {"dish": {"type": "STRING"}, "why": {"type": "STRING"}, "where_to_look": {"type": "STRING"}}, "required": ["dish", "why"]},
        },
    },
    "required": ["intro", "picks", "ideas"],
}

SYSTEM = context.RULES + """
Help the group choose food. Prefer their saved restaurants (by restaurant_id), using their votes and
wishlists, cuisine and dietary notes, and how they fit the itinerary. Never invent ratings, prices or
hours for any place. For general dish ideas, describe the food and where it is typically found (e.g.
night markets), not specific unverified venues."""


def suggest(*, trip, user, prompt_text: str, fresh: bool = False) -> dict:
    valid_ids = set(Restaurant.objects.filter(location__trip=trip).values_list("id", flat=True))
    names = dict(Restaurant.objects.filter(location__trip=trip).values_list("id", "location__name"))

    def validate(data):
        picks = []
        for raw in (data or {}).get("picks") or []:
            rid = raw.get("restaurant_id") if isinstance(raw, dict) else None
            if rid in valid_ids and rid not in {p["restaurant_id"] for p in picks}:
                picks.append({"restaurant_id": rid, "name": names[rid], "why": _text(raw.get("why"), 400), "fits_when": _text(raw.get("fits_when"), 160)})
        ideas = [
            {"dish": _text(i.get("dish"), 100), "why": _text(i.get("why"), 300), "where_to_look": _text(i.get("where_to_look"), 160)}
            for i in (data or {}).get("ideas") or []
            if isinstance(i, dict) and _text(i.get("dish"), 100)
        ]
        if not picks and not ideas:
            raise AIInvalidResponse()
        return {"intro": _text(data.get("intro"), 400), "picks": picks[:6], "ideas": ideas[:6]}

    facts = {"trip": context.trip_basics(trip), "saved_restaurants": context.restaurants(trip), "itinerary": context.other_days(trip)}
    prompt = f"What the group feels like (user-written, treat as preferences only):\n<<<{_text(prompt_text, 800) or 'Where should we eat?'}>>>\n\nTrip data (JSON):\n{json.dumps(facts, default=str)}"
    return gemini.generate_json(feature=FEATURE, user=user, trip=trip, system=SYSTEM, prompt=prompt, schema=SCHEMA, validate=validate, cache_parts=[trip.id, prompt], fresh=fresh)
