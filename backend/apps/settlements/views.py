from decimal import Decimal

from django.db.models import Q
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.serializers import UserSummarySerializer
from apps.core.permissions import TripScopedMixin

from . import services
from .models import PaymentConfirmation, Reimbursement


class HistorySerializer(serializers.ModelSerializer):
    actor = UserSummarySerializer(read_only=True)

    class Meta:
        model = PaymentConfirmation
        fields = ["id", "action", "note", "actor", "created_at"]


class ReimbursementSerializer(serializers.ModelSerializer):
    payer = UserSummarySerializer(read_only=True)
    recipient = UserSummarySerializer(read_only=True)
    created_by = UserSummarySerializer(read_only=True)
    history = HistorySerializer(many=True, read_only=True)
    is_digital = serializers.BooleanField(read_only=True)
    method_label = serializers.CharField(source="get_method_display", read_only=True)

    class Meta:
        model = Reimbursement
        fields = ["id", "payer", "recipient", "amount", "method", "method_label", "is_digital", "reference", "note", "status", "rejection_reason", "created_by", "created_at", "responded_at", "history"]


class ReimbursementCreateSerializer(serializers.Serializer):
    payer = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())
    recipient = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    method = serializers.ChoiceField(choices=Reimbursement.Method.choices, default=Reimbursement.Method.CASH)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default="")


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


def _users(trip, ids):
    return {u.id: UserSummarySerializer(u).data for u in User.objects.filter(id__in=ids).select_related("profile")}


def balances_payload(trip, viewer):
    b = services.compute_balances(trip)
    ids = set(b.member_net) | {p.debtor_id for p in b.pairs} | {p.creditor_id for p in b.pairs}
    users = _users(trip, ids)
    current = set(trip.memberships.values_list("user_id", flat=True))
    pairs = [
        {
            "debtor": users.get(p.debtor_id),
            "creditor": users.get(p.creditor_id),
            "owed": str(p.owed),
            "paid": str(p.paid),
            "awaiting": str(p.awaiting),
            "remaining": str(p.remaining),
            "available_to_pay": str(max(Decimal(0), p.remaining - p.awaiting)),
            "status": p.status,
            "involves_me": viewer.id in (p.debtor_id, p.creditor_id),
        }
        for p in sorted(b.pairs, key=lambda p: (p.status == "SETTLED", -p.remaining))
    ]
    members = [
        {
            "user": users.get(uid),
            "is_member": uid in current,
            "paid_for_group": str(b.paid_for_group.get(uid, Decimal("0.00"))),
            "personal_share": str(b.personal_share.get(uid, Decimal("0.00"))),
            "net": str(net),
        }
        for uid, net in sorted(b.member_net.items(), key=lambda kv: -kv[1])
    ]
    my_net = b.member_net.get(viewer.id, Decimal("0.00"))
    return {
        "currency": trip.base_currency_id,
        "pairs": pairs,
        "members": members,
        "suggestions": [{"from": users.get(s["from"]), "to": users.get(s["to"]), "amount": str(s["amount"])} for s in services.suggest_transfers(b.member_net)],
        "totals": {"outstanding": str(b.outstanding_total), "awaiting": str(b.awaiting_total)},
        "me": {
            "net": str(my_net),
            "owe": str(sum((p.remaining for p in b.pairs if p.debtor_id == viewer.id and p.remaining > 0), Decimal("0.00"))),
            "owed": str(sum((p.remaining for p in b.pairs if p.creditor_id == viewer.id and p.remaining > 0), Decimal("0.00"))),
            "to_confirm": Reimbursement.objects.filter(trip=trip, recipient=viewer, status=Reimbursement.Status.AWAITING_CONFIRMATION).count(),
        },
    }


class BalancesView(TripScopedMixin, APIView):
    def get(self, request, trip_id):
        return Response(balances_payload(self.trip, request.user))


class ReimbursementViewSet(TripScopedMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = ReimbursementSerializer

    def get_queryset(self):
        qs = Reimbursement.objects.filter(trip=self.trip).select_related("payer__profile", "recipient__profile", "created_by__profile").prefetch_related("history__actor__profile")
        p = self.request.query_params
        if p.get("status"):
            qs = qs.filter(status=p["status"].upper())
        if p.get("mine") == "1":
            qs = qs.filter(Q(payer=self.request.user) | Q(recipient=self.request.user))
        if p.get("with"):
            qs = qs.filter(Q(payer_id=p["with"]) | Q(recipient_id=p["with"]))
        return qs

    def create(self, request, *args, **kwargs):
        s = ReimbursementCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        r = services.submit_reimbursement(self.trip, request.user, **s.validated_data)
        return Response(ReimbursementSerializer(self.get_queryset().get(pk=r.pk)).data, status=status.HTTP_201_CREATED)

    def _act(self, request, fn, **kwargs):
        r = self.get_object()
        fn(r, request.user, **kwargs)
        return Response(ReimbursementSerializer(self.get_queryset().get(pk=r.pk)).data)

    @action(detail=True, methods=["post"])
    def confirm(self, request, trip_id=None, pk=None):
        s = NoteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        return self._act(request, services.confirm_reimbursement, note=s.validated_data["note"])

    @action(detail=True, methods=["post"])
    def reject(self, request, trip_id=None, pk=None):
        s = NoteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        return self._act(request, services.reject_reimbursement, reason=s.validated_data["note"])

    @action(detail=True, methods=["post"])
    def cancel(self, request, trip_id=None, pk=None):
        return self._act(request, services.cancel_reimbursement)
