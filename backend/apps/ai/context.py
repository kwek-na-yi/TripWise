"""The read-only trip snapshot a future AI provider would receive.

Everything here is computed by existing backend services, so a provider never
does its own arithmetic on money or invents itinerary facts. Exposed to members
via the API for transparency ("what the assistant would see").
"""

from __future__ import annotations

from apps.analytics.services import category_breakdown, jsonable, trip_summary
from apps.itinerary.models import ItineraryDay
from apps.restaurants.models import Restaurant


def trip_context(trip, user) -> dict:
    summary = trip_summary(trip)
    summary.pop("_balances", None)
    days = ItineraryDay.objects.filter(trip=trip).prefetch_related("stops__location").order_by("date")
    itinerary = [
        {
            "date": d.date.isoformat(),
            "title": d.title,
            "stops": [{"title": s.title, "kind": s.kind, "start_time": s.start_time.strftime("%H:%M") if s.start_time else None, "duration_minutes": s.duration_minutes, "place": s.location.name if s.location_id else None} for s in d.stops.all()],
        }
        for d in days
        if d.stops.all()
    ]
    food = [
        {"name": r.location.name, "status": r.status, "cuisine": r.cuisine, "verified_rating": str(r.verified_rating) if r.verified_rating is not None else None}
        for r in Restaurant.objects.filter(location__trip=trip).select_related("location")[:50]
    ]
    return jsonable(
        {
            "trip": {"name": trip.name, "destination": trip.destination, "start_date": trip.start_date.isoformat(), "end_date": trip.end_date.isoformat(), "base_currency": trip.base_currency_id, "members": [m.name for m in trip.members.all()]},
            "requested_by": user.name,
            "finance": summary,
            "categories": category_breakdown(trip),
            "itinerary": itinerary,
            "food": food,
        }
    )
