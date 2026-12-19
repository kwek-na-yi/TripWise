"""Gemini implementations of the AI interfaces (thin adapters over ``apps.ai.services``).

Expense capture stays unconnected: splitting, balances and totals are deterministic
and are never delegated to a model.
"""

from __future__ import annotations

from .. import interfaces as i
from ..services import assistant, finance, food


class GeminiTravelAssistantService(i.TravelAssistantService):
    provider = "gemini"
    connected = True

    def reply(self, conversation, message, context):
        out = assistant.reply(conversation=conversation, user=conversation.user, message=message)
        return i.AssistantReply(content=out["answer"], provider=self.provider, citations=tuple(out["follow_ups"]))


class GeminiItineraryService(i.ItineraryAIService):
    """Day planning lives in ``services.planning`` (draft → review → apply)."""

    provider = "gemini"
    connected = True

    def suggest_day_plan(self, trip, day, context):
        raise i.AIUnavailable("itinerary (use the day planner)")

    def suggest_reorder(self, trip, day, context):
        raise i.AIUnavailable("itinerary (use the day planner)")


class GeminiRestaurantService(i.RestaurantAIService):
    provider = "gemini"
    connected = True

    def recommend(self, trip, *, preferences, context):
        user = context["user"]
        out = food.suggest(trip=trip, user=user, prompt_text=preferences)
        return [i.RestaurantSuggestion(name=p["name"], reason=p["why"]) for p in out["picks"]]

    def summarise_votes(self, trip, context):
        out = food.suggest(trip=trip, user=context["user"], prompt_text="Summarise what the group has voted for and wishlisted.")
        return i.AssistantReply(content=out["intro"], provider=self.provider)


class GeminiFinancialInsightsService(i.FinancialInsightsAIService):
    provider = "gemini"
    connected = True

    def explain_spending(self, trip, context):
        out = finance.explain(trip=trip, user=context["user"], prompt_text="")
        return [i.FinancialInsight(title=out["headline"], detail=p, severity="info") for p in out["points"]]

    def answer_budget_question(self, trip, question, context):
        out = finance.explain(trip=trip, user=context["user"], prompt_text=question)
        return i.AssistantReply(content="\n".join([out["headline"], *out["points"]]), provider=self.provider)
