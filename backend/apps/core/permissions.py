"""Trip-level authorisation.

Every trip-scoped endpoint lives under ``/api/trips/<trip_id>/...`` and uses
``TripScopedMixin``. Non-members get **404** (not 403) so trip existence is not
leaked. Role checks then gate management actions.
"""

from __future__ import annotations

from django.http import Http404
from rest_framework.exceptions import PermissionDenied


def get_membership(trip_id, user):
    from apps.trips.models import TripMembership

    if not getattr(user, "is_authenticated", False):
        return None
    return TripMembership.objects.select_related("trip", "trip__base_currency", "trip__destination_currency").filter(trip_id=trip_id, user=user).first()


class TripScopedMixin:
    """Resolves ``self.trip`` and ``self.membership`` from the ``trip_id`` URL kwarg."""

    trip_kwarg = "trip_id"
    #: Set to True on views where every action requires admin/co-admin.
    manager_only = False

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        membership = get_membership(kwargs.get(self.trip_kwarg), request.user)
        if membership is None:
            raise Http404("Trip not found.")
        self.membership = membership
        self.trip = membership.trip
        if self.manager_only:
            self.require_manager()

    def require_manager(self, message: str = "Only trip admins and co-admins can do this."):
        if not self.membership.is_manager:
            raise PermissionDenied(message)

    def require_admin(self, message: str = "Only the trip admin can do this."):
        if not self.membership.is_admin:
            raise PermissionDenied(message)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["trip"] = getattr(self, "trip", None)
        ctx["membership"] = getattr(self, "membership", None)
        return ctx
