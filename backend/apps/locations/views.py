from django.conf import settings
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from rest_framework import serializers, viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core import audit
from apps.core.permissions import TripScopedMixin

from apps.itinerary.models import ItineraryDay, ItineraryStop

from . import board, destinations, external, geoapify, photos, weather
from .models import SavedLocation
from .providers import get_places_provider
from .serializers import SavedLocationSerializer

SETUP_HINT = "Add GEOAPIFY_API_KEY to backend/.env (free plan, no card needed) and restart the backend to turn on place search and routes."


def _provenance(serializer, instance=None) -> dict:
    """data_source/provider follow the coordinate source: only search results are EXTERNAL."""
    src = serializer.validated_data.get("coordinate_source", getattr(instance, "coordinate_source", ""))
    if src == SavedLocation.CoordinateSource.SEARCH:
        return {"data_source": SavedLocation.DataSource.EXTERNAL, "provider": serializer.validated_data.get("provider") or geoapify.GeoapifyPlacesProvider.name}
    return {"data_source": SavedLocation.DataSource.USER, "provider": ""}


def _trip_centre(trip):
    pts = list(SavedLocation.objects.filter(trip=trip, latitude__isnull=False).values_list("latitude", "longitude")[:200])
    if not pts:
        return None
    return (sum(float(a) for a, _ in pts) / len(pts), sum(float(b) for _, b in pts) / len(pts))


class SavedLocationViewSet(TripScopedMixin, viewsets.ModelViewSet):
    """Places saved to a trip. Any member may add; the adder or a manager may edit/delete."""

    serializer_class = SavedLocationSerializer
    filterset_fields = ["category", "visited"]

    def get_queryset(self):
        qs = SavedLocation.objects.filter(trip=self.trip).select_related("added_by__profile", "restaurant", "trip").prefetch_related(
            Prefetch("itinerary_stops", queryset=ItineraryStop.objects.select_related("day").order_by("day__date", "position"))
        )
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(name__icontains=search)
        return qs

    def create(self, request, *args, **kwargs):
        """Refuse a likely duplicate (same provider id, or same name within 200 m) unless the member insists."""
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        return board.duplicate_response(self.trip, request, s.validated_data) or super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        loc = serializer.save(trip=self.trip, added_by=self.request.user, **_provenance(serializer))
        audit.record(self.request.user, "location.created", trip=self.trip, target=loc, summary=f"saved the place {loc.name}")

    def _check_owner(self, obj):
        if obj.added_by_id != self.request.user.id and not self.membership.is_manager:
            raise PermissionDenied("Only the person who added this place or a trip admin can change it.")

    def perform_update(self, serializer):
        # Marking visited / adding notes is collaborative; other edits are owner/manager only.
        collaborative = set(serializer.validated_data) <= {"visited", "notes"}
        if not collaborative:
            self._check_owner(serializer.instance)
        extra = _provenance(serializer, serializer.instance) if {"latitude", "longitude", "coordinate_source"} & set(serializer.validated_data) else {}
        inst, data = serializer.instance, serializer.validated_data
        if any(k in data and data[k] != getattr(inst, k) for k in ("name", "latitude", "longitude")):
            extra.update(photos.reset(inst))  # a different place now: look its photo up again
        serializer.save(**extra)

    def perform_destroy(self, instance):
        self._check_owner(instance)
        audit.record(self.request.user, "location.deleted", trip=self.trip, summary=f"removed the place {instance.name}")
        instance.delete()


class PlaceSearchView(APIView):
    """Search an external places provider, if one is configured."""

    def get(self, request):
        provider = get_places_provider()
        query = (request.query_params.get("q") or "").strip()
        if not provider.enabled:
            return Response({"enabled": False, "provider": provider.name, "results": [], "message": "No places provider is configured. Add places and coordinates manually."})
        if len(query) < 2:
            return Response({"enabled": True, "provider": provider.name, "results": []})
        return Response({"enabled": True, "provider": provider.name, "results": [r.as_dict() for r in provider.search(query)]})


def _map_centre(trip):
    """Where to open the map: saved places, else the destination (keyless geocoder), else nowhere."""
    centre = _trip_centre(trip)
    if centre:
        return {"latitude": round(centre[0], 5), "longitude": round(centre[1], 5), "zoom": 12, "label": "Your saved places"}
    if weather.enabled():
        try:
            where = weather._where(trip)
        except external.ProviderError:
            where = None
        if where:
            return {"latitude": where["latitude"], "longitude": where["longitude"], "zoom": 11, "label": where["label"]}
    return None


class MapStatusView(TripScopedMixin, APIView):
    """What the map can do on this server. Never calls a provider."""

    def get(self, request, trip_id):
        on = geoapify.configured()
        return Response({
            "search": on,
            "routing": on,
            "provider": "geoapify" if on else None,
            "attribution": geoapify.ATTRIBUTION if on else "",
            "route_modes": list(geoapify.ROUTE_MODES) if on else [],
            "setup_hint": "" if on else SETUP_HINT,
            "credits_today": external.credits_today("geoapify") if on else 0,
            "daily_limit": settings.GEOAPIFY_DAILY_LIMIT,
            "weather": weather.enabled(),
            "center": _map_centre(self.trip),
        })


class TripPlaceSearchView(TripScopedMixin, APIView):
    """Search for a place to add to this trip, biased towards the trip's saved places."""

    def get(self, request, trip_id):
        provider = get_places_provider()
        query = (request.query_params.get("q") or "").strip()
        if not provider.enabled:
            return Response({"enabled": False, "provider": provider.name, "results": [], "message": SETUP_HINT})
        if len(query) < 2:
            return Response({"enabled": True, "provider": provider.name, "results": []})
        results = provider.search(query, near=_trip_centre(self.trip), user=request.user)
        return Response({"enabled": True, "provider": provider.name, "attribution": geoapify.ATTRIBUTION, "results": [r.as_dict() for r in results]})


class DayRouteRequest(serializers.Serializer):
    mode = serializers.ChoiceField(choices=list(geoapify.DAY_ROUTE_MODES), default="walk")


class LegCompareRequest(serializers.Serializer):
    from_stop = serializers.IntegerField()
    to_stop = serializers.IntegerField()
    modes = serializers.ListField(child=serializers.ChoiceField(choices=list(geoapify.COMPARE_MODES)), required=False, max_length=4)


class LegCompareView(TripScopedMixin, APIView):
    """Real routes between two stops for several ways of travelling, from Geoapify only.

    Each mode is a separate two-point route (1 credit, cached). A mode that fails is reported on its own;
    nothing is ever estimated here.
    """

    def post(self, request, trip_id):
        s = LegCompareRequest(data=request.data)
        s.is_valid(raise_exception=True)
        qs = ItineraryStop.objects.select_related("location").filter(day__trip=self.trip)
        a = get_object_or_404(qs, pk=s.validated_data["from_stop"])
        b = get_object_or_404(qs, pk=s.validated_data["to_stop"])
        base = {"from_stop": a.id, "to_stop": b.id, "provider": "geoapify", "attribution": geoapify.ATTRIBUTION}
        if not geoapify.configured():
            return Response({**base, "available": False, "reason": "not_configured", "message": SETUP_HINT, "options": []})
        if not (a.location and b.location and a.location.latitude is not None and b.location.latitude is not None):
            return Response({**base, "available": False, "reason": "missing_location", "message": "Both activities need a place with a location to compare routes.", "options": []})
        pts = [(a.location.latitude, a.location.longitude), (b.location.latitude, b.location.longitude)]
        options = []
        for mode in s.validated_data.get("modes") or geoapify.COMPARE_MODES:
            try:
                r = geoapify.route(pts, mode, user=request.user)
                options.append({"mode": mode, "available": True, "distance_m": r["distance_m"], "duration_s": r["duration_s"], "approximate": mode == "transit", "cached": r["cached"]})
            except external.ProviderError as exc:
                options.append({"mode": mode, "available": False, "message": str(exc.detail)})
                if isinstance(exc, external.ProviderLimit):
                    break  # the daily allowance is used up: don't try the remaining modes
        return Response({**base, "available": True, "options": options})


class DayRouteView(TripScopedMixin, APIView):
    """A provider route through a day's stops, in itinerary order. Only on request; never estimated."""

    def post(self, request, trip_id, pk):
        day = get_object_or_404(ItineraryDay, pk=pk, trip=self.trip)
        s = DayRouteRequest(data=request.data)
        s.is_valid(raise_exception=True)
        stops = list(day.stops.select_related("location").order_by("position"))
        located = [st for st in stops if st.location and st.location.latitude is not None]
        base = {
            "day": day.id,
            "stop_ids": [st.id for st in located],
            "skipped_stop_ids": [st.id for st in stops if st not in located],
        }
        if not geoapify.configured():
            return Response({**base, "available": False, "reason": "not_configured", "message": SETUP_HINT})
        if len(located) < 2:
            return Response({**base, "available": False, "reason": "too_few_places", "message": "Add places to at least two of this day's activities to see a route."})
        if len(located) > geoapify.MAX_ROUTE_POINTS:
            located = located[: geoapify.MAX_ROUTE_POINTS]
            base["stop_ids"] = [st.id for st in located]
        result = geoapify.route([(st.location.latitude, st.location.longitude) for st in located], s.validated_data["mode"], user=request.user)
        legs = [
            {**leg, "from_stop": located[i].id, "to_stop": located[i + 1].id}
            for i, leg in enumerate(result["legs"][: len(located) - 1])
        ]
        return Response({**base, **result, "legs": legs, "available": True})


class TripWeatherView(TripScopedMixin, APIView):
    """Daily forecast for the trip's dates (cached; see weather.py)."""

    def get(self, request, trip_id):
        try:
            return Response(weather.trip_forecast(self.trip))
        except external.ProviderError as exc:
            return Response({"available": False, "source": "Open-Meteo", "attribution": weather.ATTRIBUTION, "days": [], "message": str(exc.detail)})


class PlacePhotosView(TripScopedMixin, APIView):
    """Look up freely licensed photos for a few saved places not checked yet (see photos.py).

    The board calls this once after loading when some places have never been checked; the
    results are stored on the places, so later page loads make no outside requests.
    """

    def post(self, request, trip_id):
        return Response(photos.refresh(self.trip, user=request.user))


class DestinationLookupView(APIView):
    """Where a typed destination is and its local currency, to prefill trip setup (keyless, cached)."""

    def get(self, request):
        return Response(destinations.lookup(request.query_params.get("q", "")[:120]))
