from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from rest_framework import generics, mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core import audit
from apps.core.pagination import StandardPagination
from apps.core.permissions import TripScopedMixin

from . import services
from .models import AuditLog, Trip, TripInvitation, TripMembership
from .serializers import (
    AuditLogSerializer,
    EmailInviteSerializer,
    InvitationPreviewSerializer,
    InvitationSerializer,
    JoinCodeSerializer,
    MembershipSerializer,
    RoleSerializer,
    TripSerializer,
)


def trips_for(user):
    return (
        Trip.objects.filter(memberships__user=user)
        .select_related("base_currency", "destination_currency", "created_by__profile")
        .prefetch_related(Prefetch("memberships", queryset=TripMembership.objects.select_related("user__profile"), to_attr="prefetched_memberships"))
        .distinct()
    )


class TripViewSet(viewsets.ModelViewSet):
    """Trips the current user belongs to."""

    serializer_class = TripSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        qs = trips_for(self.request.user)
        status_filter = self.request.query_params.get("status")
        if status_filter:
            from django.utils import timezone

            today = timezone.localdate()
            if status_filter == "UPCOMING":
                qs = qs.filter(start_date__gt=today)
            elif status_filter == "ONGOING":
                qs = qs.filter(start_date__lte=today, end_date__gte=today)
            elif status_filter == "COMPLETED":
                qs = qs.filter(end_date__lt=today)
        return qs

    def perform_create(self, serializer):
        trip = services.create_trip(self.request.user, serializer.validated_data)
        serializer.instance = trip

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        trip = trips_for(request.user).get(pk=serializer.instance.pk)
        return Response(self.get_serializer(trip).data, status=status.HTTP_201_CREATED)

    def _membership(self, trip):
        return TripMembership.objects.get(trip=trip, user=self.request.user)

    def perform_update(self, serializer):
        if not self._membership(serializer.instance).is_manager:
            raise PermissionDenied("Only trip admins and co-admins can edit trip details.")
        changed = sorted(k for k in serializer.validated_data if k != "cover_image") + (["cover image"] if "cover_image" in serializer.validated_data else [])
        extra = {}
        if "destination" in serializer.validated_data and serializer.validated_data["destination"] != serializer.instance.destination:
            extra = {"destination_photo": {}, "destination_photo_checked_at": None}  # look the new place up
        trip = serializer.save(**extra)
        audit.record(self.request.user, "trip.updated", trip=trip, target=trip, summary=f"updated trip details ({', '.join(changed)})" if changed else "updated trip details")

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        trip = trips_for(request.user).get(pk=kwargs["pk"])
        response.data = self.get_serializer(trip).data
        return response

    def perform_destroy(self, instance):
        if not self._membership(instance).is_admin:
            raise PermissionDenied("Only the trip admin can delete a trip.")
        instance.delete()

    @action(detail=False, methods=["post"], url_path="join", throttle_classes=[ScopedRateThrottle])
    def join(self, request):
        serializer = JoinCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        membership = services.join_with_code(request.user, serializer.validated_data["code"])
        trip = trips_for(request.user).get(pk=membership.trip_id)
        return Response(TripSerializer(trip, context={"request": request}).data, status=status.HTTP_201_CREATED)

    def get_throttles(self):
        if self.action == "join":
            self.throttle_scope = "invite_code"
        return super().get_throttles()


class MemberViewSet(TripScopedMixin, mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = MembershipSerializer
    lookup_field = "user_id"

    def get_queryset(self):
        return self.trip.memberships.select_related("user__profile")

    def partial_update(self, request, *args, **kwargs):
        target = self.get_object()
        serializer = RoleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.change_role(self.trip, self.membership, target, serializer.validated_data["role"])
        return Response(MembershipSerializer(target).data)

    def destroy(self, request, *args, **kwargs):
        services.remove_member(self.trip, self.membership, self.get_object())
        return Response(status=status.HTTP_204_NO_CONTENT)


class TripInvitationViewSet(TripScopedMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Admin/co-admin management of a trip's invitations."""

    serializer_class = InvitationSerializer
    manager_only = True

    def get_queryset(self):
        return self.trip.invitations.select_related("created_by__profile", "accepted_by__profile", "trip")

    def create(self, request, *args, **kwargs):
        serializer = EmailInviteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invite = services.invite_by_email(self.trip, request.user, serializer.validated_data["email"])
        # The invitation exists either way (it's listed and its link works); say honestly if the email failed.
        return Response({**InvitationSerializer(invite).data, "email_sent": invite.email_sent}, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["post", "get"])
    def code(self, request, trip_id=None):
        if request.method == "GET":
            invite = self.get_queryset().filter(kind=TripInvitation.Kind.CODE, status=TripInvitation.Status.PENDING).first()
            if not invite or invite.is_expired:
                return Response({"active": None})
            return Response({"active": InvitationSerializer(invite).data})
        invite = services.generate_invite_code(self.trip, request.user)
        return Response(InvitationSerializer(invite).data, status=status.HTTP_201_CREATED)

    def destroy(self, request, *args, **kwargs):
        invite = self.get_object()
        if invite.status == TripInvitation.Status.PENDING:
            invite.status = TripInvitation.Status.REVOKED
            invite.save(update_fields=["status"])
            audit.record(request.user, "invite.revoked", trip=self.trip, target=invite, summary="revoked an invitation")
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyInvitationsView(generics.ListAPIView):
    """Pending, unexpired email invitations addressed to the current user."""

    serializer_class = InvitationPreviewSerializer

    def get_queryset(self):
        from django.utils import timezone

        return TripInvitation.objects.filter(
            kind=TripInvitation.Kind.EMAIL, email__iexact=self.request.user.email, status=TripInvitation.Status.PENDING, expires_at__gt=timezone.now()
        ).select_related("trip", "created_by__profile")


class InvitationByTokenView(APIView):
    def _get(self, token):
        return get_object_or_404(TripInvitation.objects.select_related("trip", "created_by__profile"), token=token, kind=TripInvitation.Kind.EMAIL)

    def get(self, request, token):
        invite = self._get(token)
        if invite.email.lower() != request.user.email.lower():
            raise PermissionDenied("This invitation was sent to a different email address.")
        data = InvitationPreviewSerializer(invite).data
        data["already_member"] = TripMembership.objects.filter(trip=invite.trip, user=request.user).exists()
        return Response(data)

    def post(self, request, token):
        invite = self._get(token)
        decision = request.data.get("action", "accept")
        if decision == "decline":
            if invite.email.lower() != request.user.email.lower():
                raise PermissionDenied("This invitation was sent to a different email address.")
            if invite.status == TripInvitation.Status.PENDING:
                invite.status = TripInvitation.Status.DECLINED
                invite.save(update_fields=["status"])
            return Response({"detail": "Invitation declined."})
        membership = services.accept_email_invite(request.user, invite)
        trip = trips_for(request.user).get(pk=membership.trip_id)
        return Response(TripSerializer(trip, context={"request": request}).data, status=status.HTTP_201_CREATED)


class ActivityView(TripScopedMixin, generics.ListAPIView):
    serializer_class = AuditLogSerializer
    pagination_class = StandardPagination

    def get_queryset(self):
        return AuditLog.objects.filter(trip=self.trip).select_related("actor__profile")


class TripCoverPhotosView(APIView):
    """Look up destination photos for a few of the user's trips not checked yet (see locations/photos.py).

    Called by pages that show trip covers; results are stored on the trips, so it makes no
    outside requests once every trip has been checked.
    """

    def post(self, request):
        from apps.locations import photos

        mine = Trip.objects.filter(memberships__user=request.user)
        checked = photos.refresh_trip_covers(mine, user=request.user)
        return Response({"checked": checked, "remaining": mine.filter(destination_photo_checked_at__isnull=True).count()})
