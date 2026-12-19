"""Discovery Board: everything the group has suggested for a trip, with "keen" votes, comments and
duplicate detection. It reads the same SavedLocation rows as the map and the itinerary.

Votes: restaurants keep their existing up/down votes (so Food and the board always agree; "keen" is an
up-vote); every other place uses PlaceVote.
"""

from __future__ import annotations

import math
import re
import unicodedata

from django.db import transaction
from django.db.models import Count, Prefetch
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.serializers import UserSummarySerializer
from apps.core.exceptions import error_response
from apps.core.permissions import TripScopedMixin
from apps.itinerary.models import ItineraryStop
from apps.notifications.models import Notification
from apps.notifications.services import notify

from .models import PlaceComment, PlaceVote, SavedLocation
from .serializers import SavedLocationSerializer

NEAR_M = 200  # same name within this distance = the same place


def _norm(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode() or name
    return re.sub(r"[^a-z0-9]+", " ", s.casefold()).strip()


def _metres(a, b) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (float(a[0]), float(a[1]), float(b[0]), float(b[1])))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6_371_000 * 2 * math.asin(math.sqrt(h))


def find_duplicate(trip, *, name: str, external_place_id: str = "", latitude=None, longitude=None, exclude_id=None) -> SavedLocation | None:
    """An existing place in this trip that is very likely the same one, or None."""
    qs = SavedLocation.objects.filter(trip=trip)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    if external_place_id:
        hit = qs.filter(external_place_id=external_place_id).first()
        if hit:
            return hit
    target = _norm(name)
    if not target:
        return None
    for loc in qs.only("id", "name", "latitude", "longitude", "address"):
        if _norm(loc.name) != target:
            continue
        both = latitude is not None and longitude is not None and loc.latitude is not None
        if not both or _metres((latitude, longitude), (loc.latitude, loc.longitude)) <= NEAR_M:
            return loc
    return None


def duplicate_response(trip, request, data: dict):
    """A 409 naming the existing place when ``data`` (validated location fields) looks like a duplicate,
    unless the request says ``allow_duplicate``. None when it is fine to create."""
    if str(request.data.get("allow_duplicate", "")).lower() in ("1", "true", "yes"):
        return None
    dup = find_duplicate(trip, name=data.get("name", ""), external_place_id=data.get("external_place_id", ""), latitude=data.get("latitude"), longitude=data.get("longitude"))
    if dup is None:
        return None
    return error_response(
        f"“{dup.name}” is already saved for this trip.", "duplicate_place", status.HTTP_409_CONFLICT,
        details={"existing": {"id": dup.id, "name": dup.name, "address": dup.address}},
    )


def keen_users(loc: SavedLocation) -> list:
    r = getattr(loc, "restaurant", None)
    if r is not None:
        return [v.user for v in r.votes.all() if v.value > 0]
    return [v.user for v in loc.votes.all()]


class BoardPlaceSerializer(SavedLocationSerializer):
    keen = serializers.SerializerMethodField()
    keen_count = serializers.SerializerMethodField()
    i_am_keen = serializers.SerializerMethodField()
    comment_count = serializers.IntegerField(read_only=True)

    class Meta(SavedLocationSerializer.Meta):
        fields = [*SavedLocationSerializer.Meta.fields, "keen", "keen_count", "i_am_keen", "comment_count"]

    def get_keen(self, obj):
        return UserSummarySerializer(keen_users(obj), many=True).data

    def get_keen_count(self, obj):
        return len(keen_users(obj))

    def get_i_am_keen(self, obj):
        uid = self.context["request"].user.id
        return any(u.id == uid for u in keen_users(obj))


def board_queryset(trip):
    from apps.restaurants.models import RestaurantVote

    return (
        SavedLocation.objects.filter(trip=trip)
        .select_related("added_by__profile", "restaurant", "trip")
        .prefetch_related(
            Prefetch("itinerary_stops", queryset=ItineraryStop.objects.select_related("day").order_by("day__date", "position")),
            Prefetch("votes", queryset=PlaceVote.objects.select_related("user__profile")),
            Prefetch("restaurant__votes", queryset=RestaurantVote.objects.select_related("user__profile")),
        )
        .annotate(comment_count=Count("comments", distinct=True))
        .order_by("-created_at", "-id")
    )


class BoardView(TripScopedMixin, APIView):
    """Every place the group has suggested, with keen votes, comments and planned days."""

    def get(self, request, trip_id):
        places = BoardPlaceSerializer(board_queryset(self.trip), many=True, context={"request": request}).data
        return Response({"places": places, "members": self.trip.members.count()})


class KeenView(TripScopedMixin, APIView):
    """Toggle "I'm keen" on a place."""

    def post(self, request, trip_id, pk):
        from apps.restaurants.models import RestaurantVote

        loc = get_object_or_404(SavedLocation.objects.select_related("restaurant"), pk=pk, trip=self.trip)
        with transaction.atomic():
            r = getattr(loc, "restaurant", None)
            if r is not None:
                vote = RestaurantVote.objects.filter(restaurant=r, user=request.user).first()
                if vote and vote.value > 0:
                    vote.delete()
                else:
                    RestaurantVote.objects.update_or_create(restaurant=r, user=request.user, defaults={"value": 1})
            else:
                deleted, _ = PlaceVote.objects.filter(location=loc, user=request.user).delete()
                if not deleted:
                    PlaceVote.objects.create(location=loc, user=request.user)
        loc = board_queryset(self.trip).get(pk=loc.pk)
        return Response(BoardPlaceSerializer(loc, context={"request": request}).data)


class CommentSerializer(serializers.ModelSerializer):
    author = UserSummarySerializer(read_only=True)

    class Meta:
        model = PlaceComment
        fields = ["id", "author", "body", "created_at"]
        read_only_fields = ["id", "author", "created_at"]

    def validate_body(self, v):
        v = v.strip()
        if not v:
            raise serializers.ValidationError("Write something first.")
        return v


class CommentsView(TripScopedMixin, APIView):
    def _loc(self, pk):
        return get_object_or_404(SavedLocation, pk=pk, trip=self.trip)

    def get(self, request, trip_id, pk):
        loc = self._loc(pk)
        return Response(CommentSerializer(loc.comments.select_related("author__profile"), many=True).data)

    def post(self, request, trip_id, pk):
        loc = self._loc(pk)
        s = CommentSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        comment = s.save(location=loc, author=request.user)
        # Tell whoever suggested the place, and anyone else already in the conversation.
        people = {loc.added_by_id, *loc.comments.values_list("author_id", flat=True)} - {None, request.user.id}
        recipients = list(self.trip.members.filter(pk__in=people))
        if recipients:
            notify(recipients, Notification.Kind.ITINERARY_UPDATED, f"{request.user.name} commented on {loc.name}", body=comment.body[:140], trip=self.trip, link=f"/trips/{self.trip.id}/board?place={loc.id}", actor=request.user)
        return Response(CommentSerializer(comment).data, status=status.HTTP_201_CREATED)


class CommentDetailView(TripScopedMixin, APIView):
    def delete(self, request, trip_id, pk, comment_id):
        comment = get_object_or_404(PlaceComment, pk=comment_id, location_id=pk, location__trip=self.trip)
        if comment.author_id != request.user.id and not self.membership.is_manager:
            raise PermissionDenied("Only the author or a trip admin can delete this comment.")
        comment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
