"""TravelAssistantService: answer questions about this trip in a private conversation."""

from __future__ import annotations

import json

from .. import gemini
from ..gemini import AIInvalidResponse
from . import context
from .planning import _text

FEATURE = "assistant"

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "answer": {"type": "STRING", "description": "Plain text, may use short paragraphs and '- ' bullet lines"},
        "follow_ups": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "Up to 3 short follow-up questions the user might ask next"},
    },
    "required": ["answer"],
}

SYSTEM = context.RULES + """
Answer questions about this trip: what's planned, what to do, how to arrange days, choosing between
options and simple budget questions. Base answers on the trip data; say when you are giving general
travel knowledge rather than facts from the trip. You cannot change the itinerary or expenses yourself:
suggest using "Plan a day" for itinerary changes."""


def validate(data):
    answer = str((data or {}).get("answer") or "").strip()[:4000]
    if not answer:
        raise AIInvalidResponse()
    follow = [_text(f, 140) for f in (data or {}).get("follow_ups") or [] if isinstance(f, str) and f.strip()][:3]
    return {"answer": answer, "follow_ups": follow}


def facts(trip) -> dict:
    """Exactly what the assistant is told about a trip (also shown to members for transparency)."""
    return {
        "trip": context.trip_basics(trip),
        "itinerary": context.other_days(trip, limit=31),
        "saved_places": context.places(trip, limit=40),
        "saved_restaurants": context.restaurants(trip, limit=25),
        "group_budget": context.budget_overview(trip),
    }


def reply(*, conversation, user, message: str) -> dict:
    trip = conversation.trip
    history = list(conversation.messages.exclude(content="").order_by("-id")[:9])[::-1]
    transcript = [{"role": m.role.lower(), "text": m.content[:1200]} for m in history[:-1]]
    prompt = (
        f"Conversation so far (JSON):\n{json.dumps(transcript)}\n\nNew question (user-written):\n<<<{_text(message, 2000)}>>>\n\n"
        f"Trip data (JSON):\n{json.dumps(facts(trip), default=str)}"
    )
    # Conversations aren't cached: each question is an explicit request in context.
    return gemini.generate_json(feature=FEATURE, user=user, trip=trip, system=SYSTEM, prompt=prompt, schema=SCHEMA, validate=validate, temperature=0.5)
