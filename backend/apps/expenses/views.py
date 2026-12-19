from django.db.models import Q
from django.http import FileResponse
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.core.permissions import TripScopedMixin

from . import services
from .models import Expense, SpendingGoal
from .parser import parse_expense_text
from .serializers import (
    ExpenseSerializer,
    ExpenseStatusSerializer,
    ExpenseWriteSerializer,
    ParseRequestSerializer,
    SpendingGoalSerializer,
    can_edit_expense,
)


class ExpenseViewSet(TripScopedMixin, viewsets.ModelViewSet):
    serializer_class = ExpenseSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        qs = (
            Expense.objects.filter(trip=self.trip)
            .select_related("currency", "payer__profile", "created_by__profile", "modified_by__profile", "location")
            .prefetch_related("splits__user__profile", "vendor_payments__paid_by__profile")
        )
        p = self.request.query_params
        if p.get("status"):
            wanted = p["status"].upper()
            today = timezone.localdate()
            if wanted == "OVERDUE":
                qs = qs.filter(status=Expense.Status.PENDING, payment_deadline__lt=today)
            elif wanted == "PENDING":
                qs = qs.filter(status=Expense.Status.PENDING).filter(Q(payment_deadline__isnull=True) | Q(payment_deadline__gte=today))
            else:
                qs = qs.filter(status=wanted)
        if p.get("category"):
            qs = qs.filter(category=p["category"].upper())
        if p.get("payer"):
            qs = qs.filter(payer_id=p["payer"])
        if p.get("participant"):
            qs = qs.filter(splits__user_id=p["participant"])
        if p.get("mine") == "1":
            qs = qs.filter(Q(splits__user=self.request.user) | Q(payer=self.request.user)).distinct()
        if p.get("search"):
            qs = qs.filter(Q(description__icontains=p["search"]) | Q(notes__icontains=p["search"]) | Q(booking_reference__icontains=p["search"]))
        if p.get("date_from"):
            qs = qs.filter(expense_date__gte=p["date_from"])
        if p.get("date_to"):
            qs = qs.filter(expense_date__lte=p["date_to"])
        ordering = p.get("ordering")
        if ordering in {"expense_date", "-expense_date", "amount", "-amount", "base_amount", "-base_amount", "payment_deadline", "-created_at"}:
            qs = qs.order_by(ordering, "-id")
        return qs

    def _write(self, request, instance=None, partial=False):
        serializer = ExpenseWriteSerializer(instance, data=request.data, partial=partial, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return dict(serializer.validated_data)

    def create(self, request, *args, **kwargs):
        data = self._write(request)
        expense = services.create_expense(self.trip, request.user, data)
        return Response(self.get_serializer(self.get_queryset().get(pk=expense.pk)).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        expense = self.get_object()
        if not can_edit_expense(expense, request.user, self.membership):
            raise PermissionDenied("Only the creator, the main payer or a trip admin can edit this expense.")
        data = self._write(request, expense, partial=kwargs.pop("partial", False))
        services.update_expense(expense, request.user, data)
        return Response(self.get_serializer(self.get_queryset().get(pk=expense.pk)).data)

    def destroy(self, request, *args, **kwargs):
        expense = self.get_object()
        if not can_edit_expense(expense, request.user, self.membership):
            raise PermissionDenied("Only the creator, the main payer or a trip admin can delete this expense.")
        services.delete_expense(expense, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["post"], url_path="status")
    def change_status(self, request, trip_id=None, pk=None):
        expense = self.get_object()
        if not can_edit_expense(expense, request.user, self.membership):
            raise PermissionDenied("Only the creator, the main payer or a trip admin can change this expense's status.")
        serializer = ExpenseStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.set_status(expense, request.user, serializer.validated_data["status"], serializer.validated_data.get("payment_method", ""), serializer.validated_data.get("paid_at"))
        return Response(self.get_serializer(self.get_queryset().get(pk=expense.pk)).data)

    @action(detail=True, methods=["get", "delete"])
    def receipt(self, request, trip_id=None, pk=None):
        expense = self.get_object()
        if request.method == "DELETE":
            if not can_edit_expense(expense, request.user, self.membership):
                raise PermissionDenied("You can't remove this receipt.")
            services.update_expense(expense, request.user, {"remove_receipt": True})
            return Response(status=status.HTTP_204_NO_CONTENT)
        if not expense.receipt:
            raise NotFound("This expense has no receipt.")
        filename = f"receipt-{expense.id}{expense.receipt.name[expense.receipt.name.rfind('.'):]}"
        response = FileResponse(expense.receipt.open("rb"), as_attachment=request.query_params.get("download") == "1", filename=filename)
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response

    @action(detail=False, methods=["post"])
    def parse(self, request, trip_id=None):
        """Rule-based text → suggested fields. Nothing is saved."""
        serializer = ParseRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        members = [m.user for m in self.trip.memberships.select_related("user")]
        return Response(parse_expense_text(serializer.validated_data["text"], members, self.trip.destination_currency_id, request.user))


class SpendingGoalViewSet(TripScopedMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = SpendingGoalSerializer

    def get_queryset(self):
        return SpendingGoal.objects.filter(trip=self.trip)

    def perform_create(self, serializer):
        self.require_manager("Only trip admins and co-admins can set spending goals.")
        category = serializer.validated_data.get("category", "")
        SpendingGoal.objects.filter(trip=self.trip, category=category).delete()
        serializer.save(trip=self.trip, created_by=self.request.user)

    def perform_update(self, serializer):
        self.require_manager("Only trip admins and co-admins can change spending goals.")
        serializer.save()

    def perform_destroy(self, instance):
        self.require_manager("Only trip admins and co-admins can remove spending goals.")
        instance.delete()
