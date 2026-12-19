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


class StopSerializer(serializers.ModelSerializer):
    location = LocationRefSerializer(read_only=True)
    updated_by = UserSummarySerializer(read_only=True)

    class Meta:
        model = ItineraryStop
        fields = ["id", "day", "position", "title", "kind", "location", "start_time", "duration_minutes", "travel_minutes", "travel_mode", "is_locked", "visited", "notes", "updated_by", "updated_at"]


class StopWriteSerializer(serializers.ModelSerializer):
    location = serializers.PrimaryKeyRelatedField(queryset=SavedLocation.objects.all(), required=False, allow_null=True)
    day = serializers.PrimaryKeyRelatedField(queryset=ItineraryDay.objects.all(), required=False)
    title = serializers.CharField(max_length=160, required=False, allow_blank=True)
    duration_minutes = serializers.IntegerField(min_value=5, max_value=24 * 60, required=False)
    travel_minutes = serializers.IntegerField(min_value=0, max_value=24 * 60, required=False, allow_null=True)

    class Meta:
        model = ItineraryStop
        fields = ["day", "title", "kind", "location", "start_time", "duration_minutes", "travel_minutes", "travel_mode", "is_locked", "visited", "notes"]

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
    stops = list(ItineraryStop.objects.filter(day__trip=trip).select_related("location", "updated_by__profile").order_by("position", "id"))
    by_day: dict[int, list] = {}
    for s in stops:
        by_day.setdefault(s.day_id, []).append(s)
    out = []
    for i, d in enumerate(days, start=1):
        ds = by_day.get(d.id, [])
        out.append({**DaySerializer(d).data, "index": i, "in_trip": trip.start_date <= d.date <= trip.end_date, "stops": StopSerializer(ds, many=True).data, "analysis": services.analyse(d, ds)})
    return {
        "days": out,
        "totals": {"stops": len(stops), "visited": sum(1 for s in stops if s.visited), "issues": sum(1 for d in out for x in d["analysis"]["issues"] if x["level"] == "critical")},
        "notes": "Travel times are only what members enter. Distances are straight-line estimates, not routes.",
    }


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
