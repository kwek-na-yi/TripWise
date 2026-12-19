from datetime import datetime, timedelta

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.serializers import UserSummarySerializer
from apps.core.permissions import TripScopedMixin
from apps.locations.models import SavedLocation
from apps.locations.serializers import LocationRefSerializer

from . import services
from .models import ItineraryDay, ItineraryStop


def stop_window(stop: ItineraryStop) -> tuple[datetime, datetime] | None:
    """Start and end as local date-times at the destination (the trip has no timezone, so no offset is implied)."""
    if stop.start_time is None:
        return None
    start = datetime.combine(stop.day.date, stop.start_time) + timedelta(days=1 if stop.starts_next_day else 0)
    return start, start + timedelta(minutes=stop.duration_minutes)


class StopSerializer(serializers.ModelSerializer):
    location = LocationRefSerializer(read_only=True)
    updated_by = UserSummarySerializer(read_only=True)
    starts_at = serializers.SerializerMethodField(help_text="Local date-time at the destination.")
    ends_at = serializers.SerializerMethodField(help_text="Local date-time at the destination; may be on a later date.")
    end_time = serializers.SerializerMethodField()
    ends_on_later_day = serializers.SerializerMethodField()

    class Meta:
        model = ItineraryStop
        fields = [
            "id", "day", "position", "title", "kind", "location", "start_time", "starts_next_day", "starts_at", "ends_at", "end_time", "ends_on_later_day",
            "duration_minutes", "travel_minutes", "travel_mode", "is_locked", "visited", "notes", "updated_by", "updated_at",
        ]

    def get_starts_at(self, obj):
        w = stop_window(obj)
        return w[0].isoformat(timespec="minutes") if w else None

    def get_ends_at(self, obj):
        w = stop_window(obj)
        return w[1].isoformat(timespec="minutes") if w else None

    def get_end_time(self, obj):
        w = stop_window(obj)
        return w[1].strftime("%H:%M") if w else None

    def get_ends_on_later_day(self, obj):
        w = stop_window(obj)
        return bool(w and w[1].date() > obj.day.date)


class StopWriteSerializer(serializers.ModelSerializer):
    location = serializers.PrimaryKeyRelatedField(queryset=SavedLocation.objects.all(), required=False, allow_null=True)
    day = serializers.PrimaryKeyRelatedField(queryset=ItineraryDay.objects.all(), required=False)
    title = serializers.CharField(max_length=160, required=False, allow_blank=True)
    duration_minutes = serializers.IntegerField(min_value=5, max_value=24 * 60, required=False)
    travel_minutes = serializers.IntegerField(min_value=0, max_value=24 * 60, required=False, allow_null=True)

    class Meta:
        model = ItineraryStop
        fields = ["day", "title", "kind", "location", "start_time", "starts_next_day", "duration_minutes", "travel_minutes", "travel_mode", "is_locked", "visited", "notes"]

    def validate(self, attrs):
        # Without a start time, "next day" means nothing.
        if "start_time" in attrs and attrs["start_time"] is None:
            attrs["starts_next_day"] = False
        return attrs

    def validate_day(self, day):
        if day.trip_id != self.context["trip"].id:
            raise serializers.ValidationError("Choose a day of this trip.")
        return day

    def validate_title(self, v):
        return v.strip()


class DaySerializer(serializers.ModelSerializer):
    class Meta:
        model = ItineraryDay
        fields = ["id", "date", "title", "notes", "day_start"]
        read_only_fields = ["id", "date"]


def itinerary_payload(trip):
    services.ensure_days(trip)
    days = list(ItineraryDay.objects.filter(trip=trip).select_related("trip"))
    stops = list(ItineraryStop.objects.filter(day__trip=trip).select_related("day", "location", "updated_by__profile").order_by("position", "id"))
    by_day: dict[int, list] = {}
    for s in stops:
        by_day.setdefault(s.day_id, []).append(s)
    out = []
    for i, d in enumerate(days, start=1):
        ds = by_day.get(d.id, [])
        out.append({**DaySerializer(d).data, "index": i, "in_trip": trip.start_date <= d.date <= trip.end_date, "stops": StopSerializer(ds, many=True).data, "analysis": services.analyse(d, ds)})
    _flag_overnight_clashes(days, by_day, out)
    return {
        "days": out,
        "totals": {"stops": len(stops), "visited": sum(1 for s in stops if s.visited), "issues": len({(x["code"], tuple(x["stop_ids"])) for d in out for x in d["analysis"]["issues"] if x["level"] == "critical"})},
        "notes": "Travel times are only what members enter. Distances are straight-line estimates, not routes.",
    }


def _flag_overnight_clashes(days, by_day, out) -> None:
    """A late night that runs into the next day's first timed activity is a real clash, so report it on both days."""
    for (d1, o1), (d2, o2) in zip(zip(days, out), list(zip(days, out))[1:]):
        if (d2.date - d1.date).days != 1:
            continue
        ends = [w[1] for s in by_day.get(d1.id, []) if (w := stop_window(s))]
        nxt = sorted(((w[0], s) for s in by_day.get(d2.id, []) if (w := stop_window(s))), key=lambda x: x[0])
        if not ends or not nxt:
            continue
        last_end, (first_start, first) = max(ends), nxt[0]
        if last_end > first_start:
            late = max(by_day[d1.id], key=lambda s: stop_window(s)[1] if stop_window(s) else datetime.min)
            hm = lambda dt: f"{dt.hour % 12 or 12}:{dt.minute:02d} {'AM' if dt.hour < 12 else 'PM'}"  # noqa: E731
            msg = f"“{late.title}” on {d1.date:%a %d %b} ends at {hm(last_end)} on {last_end:%a}, after “{first.title}” starts at {hm(first_start)}."
            issue = {"level": "critical", "code": "overnight_clash", "message": msg, "stop_ids": [late.id, first.id]}
            o1["analysis"]["issues"].append(issue)
            o2["analysis"]["issues"].append(issue)


class ItineraryView(TripScopedMixin, APIView):
    def get(self, request, trip_id):
        return Response(itinerary_payload(self.trip))


class DayView(TripScopedMixin, APIView):
    def patch(self, request, trip_id, pk):
        day = get_object_or_404(ItineraryDay, pk=pk, trip=self.trip)
        s = DaySerializer(day, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(s.data)


class DayReorderView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        order = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)

    def post(self, request, trip_id, pk):
        day = get_object_or_404(ItineraryDay, pk=pk, trip=self.trip)
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        services.reorder(self.trip, request.user, day, s.validated_data["order"])
        return Response(itinerary_payload(self.trip))


class DayAutoScheduleView(TripScopedMixin, APIView):
    def post(self, request, trip_id, pk):
        day = get_object_or_404(ItineraryDay, pk=pk, trip=self.trip)
        issues = services.auto_schedule(self.trip, request.user, day)
        return Response({**itinerary_payload(self.trip), "schedule_issues": issues})


class StopListView(TripScopedMixin, APIView):
    def post(self, request, trip_id):
        s = StopWriteSerializer(data=request.data, context={"trip": self.trip})
        s.is_valid(raise_exception=True)
        data = dict(s.validated_data)
        day = data.pop("day", None)
        if day is None:
            raise serializers.ValidationError({"day": ["Choose a day."]})
        stop = services.add_stop(self.trip, request.user, day, data)
        return Response(StopSerializer(stop).data, status=status.HTTP_201_CREATED)


class StopDetailView(TripScopedMixin, APIView):
    def _get(self, pk):
        return get_object_or_404(ItineraryStop.objects.select_related("day", "location"), pk=pk, day__trip=self.trip)

    def patch(self, request, trip_id, pk):
        stop = self._get(pk)
        s = StopWriteSerializer(stop, data=request.data, partial=True, context={"trip": self.trip})
        s.is_valid(raise_exception=True)
        data = dict(s.validated_data)
        if "title" in data and not data["title"]:
            raise serializers.ValidationError({"title": ["Name can't be empty."]})
        stop = services.update_stop(self.trip, request.user, stop, data)
        return Response(StopSerializer(stop).data)

    def delete(self, request, trip_id, pk):
        services.delete_stop(self.trip, request.user, self._get(pk))
        return Response(status=status.HTTP_204_NO_CONTENT)


class StopMoveView(TripScopedMixin, APIView):
    class In(serializers.Serializer):
        day = serializers.IntegerField()
        position = serializers.IntegerField(min_value=1, required=False, allow_null=True)

    def post(self, request, trip_id, pk):
        stop = get_object_or_404(ItineraryStop, pk=pk, day__trip=self.trip)
        s = self.In(data=request.data)
        s.is_valid(raise_exception=True)
        target = get_object_or_404(ItineraryDay, pk=s.validated_data["day"], trip=self.trip)
        services.move(self.trip, request.user, stop, target, s.validated_data.get("position"))
        return Response(itinerary_payload(self.trip))
