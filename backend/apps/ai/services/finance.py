"""FinancialExplanationService: explain the budget in plain language.

All figures are calculated by TripWise's analytics service and passed in; Gemini only
explains them. Individual members' balances are never sent.
"""

from __future__ import annotations

import json

from .. import gemini
from ..gemini import AIInvalidResponse
from . import context
from .planning import _text

FEATURE = "budget_explain"

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "headline": {"type": "STRING"},
        "points": {"type": "ARRAY", "items": {"type": "STRING"}},
        "tips": {"type": "ARRAY", "items": {"type": "STRING"}},
    },
    "required": ["headline", "points", "tips"],
}

SYSTEM = context.RULES + """
Explain the group's spending in plain, friendly language for people who don't like numbers.
- Only quote figures that appear in the data, in its currency; do not compute new totals.
- If asked whether something fits the budget and its cost is unknown, say what to check instead.
- Give two or three simple, budget-conscious suggestions."""


def validate(data):
    points = [_text(p, 300) for p in (data or {}).get("points") or [] if isinstance(p, str) and p.strip()][:5]
    tips = [_text(t, 300) for t in (data or {}).get("tips") or [] if isinstance(t, str) and t.strip()][:4]
    headline = _text((data or {}).get("headline"), 200)
    if not headline and not points:
        raise AIInvalidResponse()
    return {"headline": headline, "points": points, "tips": tips}


def explain(*, trip, user, prompt_text: str, fresh: bool = False) -> dict:
    facts = {"trip": context.trip_basics(trip), "budget": context.budget_overview(trip)}
    question = _text(prompt_text, 600) or "How are we doing on budget?"
    prompt = f"Question (user-written):\n<<<{question}>>>\n\nGroup budget figures calculated by TripWise (JSON):\n{json.dumps(facts, default=str)}"
    return gemini.generate_json(feature=FEATURE, user=user, trip=trip, system=SYSTEM, prompt=prompt, schema=SCHEMA, validate=validate, cache_parts=[trip.id, prompt], fresh=fresh, temperature=0.4)
