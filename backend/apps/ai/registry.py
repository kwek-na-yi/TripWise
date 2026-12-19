"""Resolves the AI service implementations to use.

``settings.AI_PROVIDER`` selects a provider; only ``"none"`` exists today. To add
one later, implement the interfaces in ``apps/ai/providers/<name>.py`` and add it
to ``PROVIDERS`` — no view or frontend change is needed.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.conf import settings

from . import interfaces as i


@dataclass(frozen=True)
class Capability:
    key: str
    name: str
    description: str
    interface: type


CAPABILITIES = [
    Capability("assistant", "Travel assistant", "Answer questions about your trip using its real data.", i.TravelAssistantService),
    Capability("expenses", "Expense capture", "Turn receipts and messages into draft expenses for you to review.", i.ExpenseAIService),
    Capability("insights", "Spending insights", "Explain where the money is going, based on the trip's analytics.", i.FinancialInsightsAIService),
    Capability("itinerary", "Itinerary ideas", "Suggest stops and orderings, re-checked by the itinerary engine.", i.ItineraryAIService),
    Capability("food", "Food ideas", "Suggest places to eat with sources, and summarise the group's votes.", i.RestaurantAIService),
]

PROVIDERS: dict[str, dict[str, type]] = {
    "none": {
        "assistant": i.NotConnectedTravelAssistantService,
        "expenses": i.NotConnectedExpenseAIService,
        "insights": i.NotConnectedFinancialInsightsAIService,
        "itinerary": i.NotConnectedItineraryAIService,
        "food": i.NotConnectedRestaurantAIService,
    }
}


def provider_name() -> str:
    name = getattr(settings, "AI_PROVIDER", "none") or "none"
    return name if name in PROVIDERS else "none"


def get_service(capability: str):
    return PROVIDERS[provider_name()][capability]()


def status() -> dict:
    provider = provider_name()
    services = []
    for c in CAPABILITIES:
        impl = PROVIDERS[provider][c.key]
        services.append({"key": c.key, "name": c.name, "description": c.description, "interface": c.interface.__name__, "connected": bool(getattr(impl, "connected", False))})
    connected = any(s["connected"] for s in services)
    return {
        "provider": provider,
        "connected": connected,
        "message": "AI features are not connected yet. Messages you write are saved but not sent to any AI model, and nothing here is generated." if not connected else "",
        "services": services,
    }
