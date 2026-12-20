from __future__ import annotations

from datetime import timedelta

from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.core import audit
from apps.core.exceptions import BusinessRuleError
from apps.notifications.models import Notification
from apps.notifications.services import notify, trip_members
from apps.trips.models import Trip

from . import engine
from .models import ItineraryDay, ItineraryStop


def ensure_days(trip: Trip) -> None:
    """Create a day for every trip date; drop empty days that fall outside the dates."""
    existing = set(ItineraryDay.objects.filter(trip=trip).values_list("date", flat=True))
    wanted = {trip.start_date + timedelta(days=i) for i in range((trip.end_date - trip.start_date).days + 1)}
    missing = wanted - existing
    if missing:
        ItineraryDay.objects.bulk_create([ItineraryDay(trip=trip, date=d) for d in sorted(missing)], ignore_conflicts=True)
    ItineraryDay.objects.filter(trip=trip, stops__isnull=True).exclude(date__in=wanted).delete()


def _stop_in(s: ItineraryStop) -> engine.StopIn:
    loc = s.location
    return engine.StopIn(
        id=s.id, title=s.title, start=engine.to_min(s.start_time, s.starts_next_day), duration=s.duration_minutes, travel=s.travel_minutes,
        locked=s.is_locked, lat=float(loc.latitude) if loc and loc.latitude is not None else None,
        lng=float(loc.longitude) if loc and loc.longitude is not None else None, location_id=loc.id if loc else None,
        kind=s.kind,
    )


def analyse(day: ItineraryDay, stops: list[ItineraryStop] | None = None) -> dict:
    stops = stops if stops is not None else list(day.stops.select_related("location"))
    result = engine.analyse_day([_stop_in(s) for s in stops])
    trip = day.trip
    if not (trip.start_date <= day.date <= trip.end_date):
        result["issues"].insert(0, {"level": "warning", "code": "outside_trip", "message": "This day is outside the trip dates. Move its stops to another day.", "stop_ids": [s.id for s in stops]})
    return result


def _touch(trip: Trip, actor, summary: str) -> None:
    audit.record(actor, "itinerary.updated", trip=trip, summary=summary)
    today = timezone.localdate().isoformat()
    notify(
        trip_members(trip, exclude=actor), Notification.Kind.ITINERARY_UPDATED, f"{actor.name} updated the itinerary",
        body=summary, trip=trip, link=f"/trips/{trip.id}/itinerary", actor=actor, dedupe_key=f"itinerary:{trip.id}:{actor.id}:{today}",
    )


def _lock(trip: Trip):
    Trip.objects.select_for_update().filter(pk=trip.pk).first()


def _check_location(trip: Trip, location):
    if location is not None and location.trip_id != trip.id:
        raise BusinessRuleError("That place isn't saved to this trip.")


@transaction.atomic
def add_stop(trip: Trip, actor, day: ItineraryDay, data: dict) -> ItineraryStop:
    _lock(trip)
    _check_location(trip, data.get("location"))
    location = data.get("location")
    if location is not None:
        data.setdefault("title", location.name)
        if location.estimated_duration_minutes and "duration_minutes" not in data:
            data["duration_minutes"] = location.estimated_duration_minutes
    if not data.get("title"):
        raise BusinessRuleError("Give the stop a name or choose a saved place.")
    position = (day.stops.aggregate(m=Max("position"))["m"] or 0) + 1
    stop = ItineraryStop.objects.create(day=day, position=position, created_by=actor, updated_by=actor, **data)
    _touch(trip, actor, f"added “{stop.title}” to {day.date:%a %d %b}")
    return stop


@transaction.atomic
def update_stop(trip: Trip, actor, stop: ItineraryStop, data: dict) -> ItineraryStop:
    _lock(trip)
    _check_location(trip, data.get("location"))
    new_day = data.pop("day", None)
    for k, v in data.items():
        setattr(stop, k, v)
    stop.updated_by = actor
    if new_day is not None and new_day.id != stop.day_id:
        stop.day = new_day
        stop.position = (new_day.stops.aggregate(m=Max("position"))["m"] or 0) + 1
    stop.save()
    _touch(trip, actor, f"updated “{stop.title}”")
    return stop


@transaction.atomic
def delete_stop(trip: Trip, actor, stop: ItineraryStop) -> None:
    _lock(trip)
    title = stop.title
    day = stop.day
    stop.delete()
    _renumber(day)
    _touch(trip, actor, f"removed “{title}” from {day.date:%a %d %b}")


def _renumber(day: ItineraryDay) -> None:
    for i, s in enumerate(day.stops.order_by("position", "id"), start=1):
        if s.position != i:
            ItineraryStop.objects.filter(pk=s.pk).update(position=i)


@transaction.atomic
def reorder(trip: Trip, actor, day: ItineraryDay, ids: list[int]) -> None:
    _lock(trip)
    stops = {s.id: s for s in day.stops.all()}
    if sorted(ids) != sorted(stops):
        raise BusinessRuleError("The new order must list every stop on this day exactly once.", code="order_mismatch")
    current = [s.id for s in sorted(stops.values(), key=lambda s: (s.position, s.id))]
    for i, (old_id, new_id) in enumerate(zip(current, ids)):
        if stops[old_id].is_locked and old_id != new_id:
            raise BusinessRuleError(f"“{stops[old_id].title}” is locked in place. Unlock it to move it.", code="locked")
    for i, sid in enumerate(ids, start=1):
        ItineraryStop.objects.filter(pk=sid).update(position=i)
    _touch(trip, actor, f"reordered {day.date:%a %d %b}")


@transaction.atomic
def move(trip: Trip, actor, stop: ItineraryStop, target_day: ItineraryDay, position: int | None) -> ItineraryStop:
    _lock(trip)
    if stop.is_locked:
        raise BusinessRuleError(f"“{stop.title}” is locked. Unlock it to move it.", code="locked")
    source = stop.day
    others = list(target_day.stops.exclude(pk=stop.pk).order_by("position", "id"))
    position = len(others) + 1 if position is None else max(1, min(position, len(others) + 1))
    others.insert(position - 1, stop)
    stop.day = target_day
    stop.updated_by = actor
    stop.save(update_fields=["day", "updated_by", "updated_at"])
    for i, s in enumerate(others, start=1):
        ItineraryStop.objects.filter(pk=s.pk).update(position=i)
    if source.id != target_day.id:
        _renumber(source)
    _touch(trip, actor, f"moved “{stop.title}” to {target_day.date:%a %d %b}")
    stop.refresh_from_db()
    return stop


@transaction.atomic
def auto_schedule(trip: Trip, actor, day: ItineraryDay) -> list[dict]:
    _lock(trip)
    stops = list(day.stops.select_related("location"))
    if not stops:
        raise BusinessRuleError("Add some stops before auto-scheduling.")
    times, issues = engine.auto_schedule([_stop_in(s) for s in stops], engine.to_min(day.day_start))
    for s in stops:
        if not s.is_locked:
            t, next_day = engine.from_min(times[s.id])
            ItineraryStop.objects.filter(pk=s.pk).update(start_time=t, starts_next_day=next_day, updated_by=actor)
    _touch(trip, actor, f"auto-scheduled {day.date:%a %d %b}")
    return [i.as_dict() for i in issues]
