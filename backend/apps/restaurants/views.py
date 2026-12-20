from django.db import transaction
from django.db.models import Count, Prefetch, Q, Sum
from django.db.models.functions import Coalesce
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.core import audit
from apps.core.permissions import TripScopedMixin
from apps.itinerary.models import ItineraryStop
from apps.locations.board import duplicate_response
from apps.locations import photos
from apps.locations.models import SavedLocation

from .models import Restaurant, RestaurantVote, RestaurantWish
from .serializers import RestaurantSerializer

COLLABORATIVE = {"visited", "notes", "status"}


class VoteSerializer(serializers.Serializer):
    value = serializers.ChoiceField(choices=[1, 0, -1])


class RestaurantViewSet(TripScopedMixin, viewsets.ModelViewSet):
    serializer_class = RestaurantSerializer

    def get_queryset(self):
        qs = (
            Restaurant.objects.filter(location__trip=self.trip)
            .select_related("location__added_by__profile")
            .prefetch_related("votes", "wishes", Prefetch("location__itinerary_stops", queryset=ItineraryStop.objects.select_related("day")))
            .annotate(score=Coalesce(Sum("votes__value"), 0))
        )
        p = self.request.query_params
        if p.get("search"):
            s = p["search"]
            qs = qs.filter(Q(location__name__icontains=s) | Q(cuisine__icontains=s) | Q(must_try__icontains=s) | Q(location__address__icontains=s))
        if p.get("status"):
            qs = qs.filter(status=p["status"].upper())
        if p.get("category"):
            qs = qs.filter(location__category=p["category"].upper())
        if p.get("visited") in ("0", "1"):
            qs = qs.filter(location__visited=p["visited"] == "1")
        if p.get("wishlist") == "1":
            qs = qs.filter(wishes__user=self.request.user)
        if p.get("price"):
            qs = qs.filter(price_level=p["price"])
        if p.get("ids"):
            ids = [int(x) for x in p["ids"].split(",") if x.strip().isdigit()][:4]
            qs = qs.filter(id__in=ids)
        ordering = {"votes": ("-score", "-created_at"), "name": ("location__name",), "newest": ("-created_at",), "price": ("price_level", "location__name")}.get(p.get("ordering", "votes"), ("-score", "-created_at"))
        return qs.order_by(*ordering, "-id")

    def create(self, request, *args, **kwargs):
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        return duplicate_response(self.trip, request, s.validated_data["location"]) or super().create(request, *args, **kwargs)

    @transaction.atomic
    def perform_create(self, serializer):
        loc_data = serializer.validated_data.pop("location")
        location = SavedLocation.objects.create(trip=self.trip, added_by=self.request.user, **loc_data)
        r = serializer.save(location=location)
        audit.record(self.request.user, "restaurant.created", trip=self.trip, target=r, summary=f"saved the restaurant {location.name}")

    def _check_owner(self, obj):
        if obj.location.added_by_id != self.request.user.id and not self.membership.is_manager:
            raise PermissionDenied("Only the person who added this place or a trip admin can change its details.")

    @transaction.atomic
    def perform_update(self, serializer):
        loc_data = serializer.validated_data.pop("location", {})
        changed = set(loc_data) | set(serializer.validated_data)
        if not changed <= COLLABORATIVE:
            self._check_owner(serializer.instance)
        location = serializer.instance.location
        moved = any(k in loc_data and loc_data[k] != getattr(location, k) for k in ("name", "latitude", "longitude"))
        for k, v in loc_data.items():
            setattr(location, k, v)
        if moved:
            for k, v in photos.reset(location).items():
                setattr(location, k, v)
        location.save()
        serializer.save()

    def perform_destroy(self, instance):
        self._check_owner(instance)
        audit.record(self.request.user, "restaurant.deleted", trip=self.trip, summary=f"removed the restaurant {instance.location.name}")
        instance.location.delete()  # cascades to the restaurant

    def _fresh(self, pk):
        return RestaurantSerializer(self.get_queryset().get(pk=pk), context=self.get_serializer_context()).data

    @action(detail=True, methods=["post"])
    def vote(self, request, trip_id=None, pk=None):
        r = self.get_object()
        s = VoteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        value = s.validated_data["value"]
        if value == 0:
            RestaurantVote.objects.filter(restaurant=r, user=request.user).delete()
        else:
            RestaurantVote.objects.update_or_create(restaurant=r, user=request.user, defaults={"value": value})
        return Response(self._fresh(r.pk))

    @action(detail=True, methods=["post", "delete"])
    def wishlist(self, request, trip_id=None, pk=None):
        r = self.get_object()
        if request.method == "DELETE":
            RestaurantWish.objects.filter(restaurant=r, user=request.user).delete()
        else:
            RestaurantWish.objects.get_or_create(restaurant=r, user=request.user)
        return Response(self._fresh(r.pk))

    @action(detail=False, methods=["get"])
    def summary(self, request, trip_id=None):
        qs = Restaurant.objects.filter(location__trip=self.trip)
        return Response({
            "total": qs.count(),
            "visited": qs.filter(location__visited=True).count(),
            "shortlisted": qs.filter(status=Restaurant.Status.SHORTLIST).count(),
            "booked": qs.filter(status=Restaurant.Status.BOOKED).count(),
            "my_wishlist": qs.filter(wishes__user=request.user).count(),
        })
