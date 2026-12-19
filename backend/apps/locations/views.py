from rest_framework import viewsets
from rest_framework.exceptions import PermissionDenied

from apps.core import audit
from apps.core.permissions import TripScopedMixin

from .models import SavedLocation
from .serializers import SavedLocationSerializer


class SavedLocationViewSet(TripScopedMixin, viewsets.ModelViewSet):
    """Places saved to a trip. Any member may add; the adder or a manager may edit/delete."""

    serializer_class = SavedLocationSerializer
    filterset_fields = ["category", "visited"]

    def get_queryset(self):
        qs = SavedLocation.objects.filter(trip=self.trip).select_related("added_by__profile", "restaurant")
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(name__icontains=search)
        return qs

    def perform_create(self, serializer):
        loc = serializer.save(trip=self.trip, added_by=self.request.user)
        audit.record(self.request.user, "location.created", trip=self.trip, target=loc, summary=f"saved the place {loc.name}")

    def _check_owner(self, obj):
        if obj.added_by_id != self.request.user.id and not self.membership.is_manager:
            raise PermissionDenied("Only the person who added this place or a trip admin can change it.")

    def perform_update(self, serializer):
        # Marking visited / adding notes is collaborative; other edits are owner/manager only.
        collaborative = set(serializer.validated_data) <= {"visited", "notes"}
        if not collaborative:
            self._check_owner(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        self._check_owner(instance)
        audit.record(self.request.user, "location.deleted", trip=self.trip, summary=f"removed the place {instance.name}")
        instance.delete()
