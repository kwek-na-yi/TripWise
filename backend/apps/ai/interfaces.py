"""Contracts for TripWise's future AI features.

Nothing here talks to a model. Each interface describes what a provider must
implement; ``NotConnected*`` implementations are registered by default and raise
:class:`AIUnavailable`, so callers can never receive fabricated output.

Ground rules every implementation must follow:

* **Proposals, not writes.** AI output is returned as *proposal* dataclasses. A
  proposal only becomes data when a member accepts it and it passes through the
  normal API/serializer/service path (e.g. expense split validation, itinerary
  engine checks). AI code never writes models directly and never bypasses
  backend validation.
* **Ground truth comes from the backend.** Providers receive the
  :func:`apps.ai.context.trip_context` snapshot. Money is computed by the
  analytics/settlements services, not by a model.
* **No invented facts.** Ratings, prices, opening hours and travel times must be
  cited to a source or omitted; uncertain values are flagged, not guessed.
* **Keys stay server-side.** Credentials are read from environment variables in
  the backend only and are never sent to the frontend.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date, time
from decimal import Decimal


class AIUnavailable(Exception):
    """Raised by every placeholder implementation: no AI provider is configured."""

    code = "ai_not_connected"

    def __init__(self, capability: str):
        super().__init__(f"The {capability} assistant is not connected yet.")
        self.capability = capability


# --- Proposal types ---------------------------------------------------------------


@dataclass(frozen=True)
class ProposedExpense:
    description: str
    amount: Decimal
    currency: str
    category: str
    expense_date: date | None = None
    payer_id: int | None = None
    participant_ids: tuple[int, ...] = ()
    confidence: float = 0.0
    source_note: str = ""  # e.g. "parsed from uploaded receipt"


@dataclass(frozen=True)
class FinancialInsight:
    title: str
    detail: str
    severity: str  # info | warning | serious | critical
    evidence: dict = field(default_factory=dict)  # backend figures the insight relies on


@dataclass(frozen=True)
class ProposedStop:
    title: str
    day: date
    start_time: time | None = None
    duration_minutes: int | None = None
    location_id: int | None = None
    rationale: str = ""


@dataclass(frozen=True)
class RestaurantSuggestion:
    name: str
    cuisine: str = ""
    reason: str = ""
    source_url: str = ""  # required for any factual claim (rating, hours, price)
    location_id: int | None = None


@dataclass(frozen=True)
class AssistantReply:
    content: str
    provider: str
    citations: tuple[str, ...] = ()


# --- Interfaces ------------------------------------------------------------------


class ExpenseAIService(ABC):
    capability = "expenses"

    @abstractmethod
    def parse_receipt(self, trip, image_bytes: bytes, *, uploaded_by) -> ProposedExpense: ...

    @abstractmethod
    def parse_text(self, trip, text: str, *, author) -> list[ProposedExpense]: ...

    @abstractmethod
    def suggest_category(self, description: str) -> str: ...


class FinancialInsightsAIService(ABC):
    capability = "insights"

    @abstractmethod
    def explain_spending(self, trip, context: dict) -> list[FinancialInsight]: ...

    @abstractmethod
    def answer_budget_question(self, trip, question: str, context: dict) -> AssistantReply: ...


class ItineraryAIService(ABC):
    capability = "itinerary"

    @abstractmethod
    def suggest_day_plan(self, trip, day: date, context: dict) -> list[ProposedStop]: ...

    @abstractmethod
    def suggest_reorder(self, trip, day: date, context: dict) -> list[int]:
        """Return stop ids in a suggested order; the itinerary engine re-validates it."""


class RestaurantAIService(ABC):
    capability = "food"

    @abstractmethod
    def recommend(self, trip, *, preferences: str, context: dict) -> list[RestaurantSuggestion]: ...

    @abstractmethod
    def summarise_votes(self, trip, context: dict) -> AssistantReply: ...


class TravelAssistantService(ABC):
    capability = "assistant"

    @abstractmethod
    def reply(self, conversation, message: str, context: dict) -> AssistantReply: ...


# --- Default placeholders ---------------------------------------------------------


def _unavailable(self, *args, **kwargs):
    raise AIUnavailable(self.capability)


def _placeholder(base: type) -> type:
    methods = {name: _unavailable for name in base.__abstractmethods__}
    return type(f"NotConnected{base.__name__}", (base,), {**methods, "provider": "none", "connected": False})


NotConnectedExpenseAIService = _placeholder(ExpenseAIService)
NotConnectedFinancialInsightsAIService = _placeholder(FinancialInsightsAIService)
NotConnectedItineraryAIService = _placeholder(ItineraryAIService)
NotConnectedRestaurantAIService = _placeholder(RestaurantAIService)
NotConnectedTravelAssistantService = _placeholder(TravelAssistantService)
