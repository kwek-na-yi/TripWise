"""Balances and reimbursements.

Debts arise only from **PAID** expenses: when the main payer has paid the
vendor, every other participant owes the payer their base-currency share.
Planned and pending expenses create no debt yet.

Balances are tracked per *pair of members* so that the history of who paid for
whom is respected, and opposite debts within a pair net off. Confirmed
reimbursements reduce the pair's outstanding amount; reimbursements awaiting
confirmation are shown separately and reserve that amount (so the same debt
cannot be paid twice).
"""

from __future__ import annotations

from apps.core.money import label as money_label

from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from apps.core import audit
from apps.core.exceptions import BusinessRuleError
from apps.core.money import ZERO, q
from apps.expenses.models import Expense, ExpenseSplit
from apps.notifications.models import Notification
from apps.notifications.services import notify
from apps.trips.models import Trip

from .models import PaymentConfirmation, Reimbursement

EPS = Decimal("0.005")


@dataclass
class PairBalance:
    debtor_id: int
    creditor_id: int
    owed: Decimal  # net amount owed from expenses (after netting the pair)
    paid: Decimal  # confirmed reimbursements debtor -> creditor (net of reverse)
    awaiting: Decimal  # submitted debtor -> creditor, not yet confirmed
    remaining: Decimal  # owed - paid (what is still outstanding)
    last_rejected: bool = False
    status: str = "UNPAID"


@dataclass
class TripBalances:
    pairs: list[PairBalance]
    member_net: dict[int, Decimal]
    paid_for_group: dict[int, Decimal] = field(default_factory=dict)
    personal_share: dict[int, Decimal] = field(default_factory=dict)

    @property
    def outstanding_total(self) -> Decimal:
        return sum((p.remaining for p in self.pairs if p.remaining > 0), ZERO)

    @property
    def awaiting_total(self) -> Decimal:
        return sum((p.awaiting for p in self.pairs), ZERO)

    def pair(self, a: int, b: int) -> PairBalance | None:
        for p in self.pairs:
            if {p.debtor_id, p.creditor_id} == {a, b}:
                return p
        return None


def _status(p: PairBalance) -> str:
    if p.awaiting > 0:
        return "AWAITING_CONFIRMATION"
    if p.remaining <= EPS:
        return "SETTLED"
    if p.last_rejected:
        return "REJECTED"
    if p.paid > 0:
        return "PARTIALLY_PAID"
    return "UNPAID"


def compute_balances(trip: Trip) -> TripBalances:
    # gross[(debtor, creditor)] from paid expenses
    gross: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
    rows = (
        ExpenseSplit.objects.filter(expense__trip=trip, expense__status=Expense.Status.PAID)
        .values("user_id", "expense__payer_id")
        .annotate(total=Sum("base_share_amount"))
    )
    personal_share: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for r in rows:
        personal_share[r["user_id"]] += r["total"]
        if r["user_id"] != r["expense__payer_id"]:
            gross[(r["user_id"], r["expense__payer_id"])] += r["total"]

    paid_for_group: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for r in Expense.objects.filter(trip=trip, status=Expense.Status.PAID).values("payer_id").annotate(total=Sum("base_amount")):
        paid_for_group[r["payer_id"]] += r["total"]

    confirmed: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
    awaiting: dict[tuple[int, int], Decimal] = defaultdict(lambda: ZERO)
    for r in Reimbursement.objects.filter(trip=trip, status__in=[Reimbursement.Status.CONFIRMED, Reimbursement.Status.AWAITING_CONFIRMATION]).values("payer_id", "recipient_id", "status").annotate(total=Sum("amount")):
        target = confirmed if r["status"] == Reimbursement.Status.CONFIRMED else awaiting
        target[(r["payer_id"], r["recipient_id"])] += r["total"]

    latest_by_pair: dict[frozenset, str] = {}
    for r in Reimbursement.objects.filter(trip=trip).exclude(status=Reimbursement.Status.CANCELLED).order_by("created_at", "id").values("payer_id", "recipient_id", "status"):
        latest_by_pair[frozenset((r["payer_id"], r["recipient_id"]))] = r["status"]

    member_ids = list(trip.memberships.values_list("user_id", flat=True))
    involved = set(member_ids) | {u for k in list(gross) + list(confirmed) + list(awaiting) for u in k}
    pairs: list[PairBalance] = []
    ids = sorted(involved)
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            owed_ab = gross[(a, b)] - gross[(b, a)]  # positive: a owes b
            paid_ab = confirmed[(a, b)] - confirmed[(b, a)]
            net = owed_ab - paid_ab
            if owed_ab == 0 and paid_ab == 0 and awaiting[(a, b)] == 0 and awaiting[(b, a)] == 0:
                continue
            if net > 0 or (net == 0 and owed_ab >= 0):
                debtor, creditor, owed, paid, rem = a, b, owed_ab, paid_ab, net
            else:
                debtor, creditor, owed, paid, rem = b, a, -owed_ab, -paid_ab, -net
            p = PairBalance(debtor, creditor, q(owed), q(paid), q(awaiting[(debtor, creditor)]), q(rem))
            p.last_rejected = latest_by_pair.get(frozenset((a, b))) == Reimbursement.Status.REJECTED
            p.status = _status(p)
            pairs.append(p)

    member_net: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for p in pairs:
        member_net[p.creditor_id] += p.remaining
        member_net[p.debtor_id] -= p.remaining
    for uid in member_ids:
        member_net.setdefault(uid, ZERO)
    return TripBalances(pairs=pairs, member_net=dict(member_net), paid_for_group=dict(paid_for_group), personal_share=dict(personal_share))


def settle_plan(balances: TripBalances) -> list[dict]:
    """Every payment still needed to clear all balances, largest first.

    Payments are recorded per pair (see submit_reimbursement), so the plan follows the pairs: each
    step can be recorded exactly as listed. A plan built from net balances alone can have fewer
    steps but sends money between people who owe each other nothing, which the app would refuse.
    Amounts already submitted and awaiting confirmation are left out.
    """
    steps = [
        {"from": p.debtor_id, "to": p.creditor_id, "amount": q(p.remaining - p.awaiting)}
        for p in balances.pairs
        if p.remaining - p.awaiting > EPS
    ]
    return sorted(steps, key=lambda s: (-s["amount"], s["from"], s["to"]))


def member_has_open_balance(trip: Trip, user) -> bool:
    balances = compute_balances(trip)
    return any((p.remaining > EPS or p.awaiting > 0) and user.id in (p.debtor_id, p.creditor_id) for p in balances.pairs)


def _history(r: Reimbursement, actor, action: str, note: str = "") -> None:
    PaymentConfirmation.objects.create(reimbursement=r, actor=actor, action=action, note=note)


def _available_to_pay(trip: Trip, debtor_id: int, creditor_id: int) -> Decimal:
    p = compute_balances(trip).pair(debtor_id, creditor_id)
    if p is None or p.debtor_id != debtor_id:
        return ZERO
    return max(ZERO, p.remaining - p.awaiting)


@transaction.atomic
def submit_reimbursement(trip: Trip, actor, *, payer, recipient, amount: Decimal, method: str, note: str = "", reference: str = "") -> Reimbursement:
    """Create a reimbursement.

    * The debtor (``payer``) submits "I paid you" → awaits the recipient's confirmation.
    * The creditor (``recipient``) can record money they received → confirmed immediately.
    """
    Trip.objects.select_for_update().get(pk=trip.pk)
    if actor.id not in (payer.id, recipient.id):
        raise PermissionDenied("You can only record reimbursements you sent or received.")
    if payer.id == recipient.id:
        raise BusinessRuleError("Choose two different members.")
    member_ids = set(trip.memberships.values_list("user_id", flat=True))
    if payer.id not in member_ids or recipient.id not in member_ids:
        raise BusinessRuleError("Both people must be members of this trip.")
    amount = q(amount)
    if amount <= 0:
        raise BusinessRuleError("Amount must be greater than zero.")
    available = _available_to_pay(trip, payer.id, recipient.id)
    if available <= 0:
        raise BusinessRuleError(f"{payer.name} doesn't currently owe {recipient.name} anything (pending payments included).", code="nothing_owed")
    if amount > available:
        raise BusinessRuleError(f"That's more than what's outstanding. {payer.name} owes {recipient.name} {available} {trip.base_currency_id} (after pending payments).", code="overpayment")

    recording = actor.id == recipient.id
    r = Reimbursement.objects.create(
        trip=trip, payer=payer, recipient=recipient, amount=amount, method=method, note=note, reference=reference, created_by=actor,
        status=Reimbursement.Status.CONFIRMED if recording else Reimbursement.Status.AWAITING_CONFIRMATION,
        responded_at=timezone.now() if recording else None,
    )
    _history(r, actor, PaymentConfirmation.Action.RECORDED if recording else PaymentConfirmation.Action.SUBMITTED, note)
    link = f"/trips/{trip.id}/settlements"
    if recording:
        audit.record(actor, "reimbursement.recorded", trip=trip, target=r, summary=f"recorded receiving {amount} {trip.base_currency_id} from {payer.name}")
        notify([payer], Notification.Kind.REIMBURSEMENT_CONFIRMED, f"{recipient.name} recorded your payment of {money_label(amount, trip.base_currency_id)}", trip=trip, link=link, actor=actor)
    else:
        audit.record(actor, "reimbursement.submitted", trip=trip, target=r, summary=f"paid back {amount} {trip.base_currency_id} to {recipient.name}")
        notify([recipient], Notification.Kind.REIMBURSEMENT_SUBMITTED, f"{payer.name} says they paid you {money_label(amount, trip.base_currency_id)}", body="Confirm once you've received it.", trip=trip, link=link, actor=actor, dedupe_key=_submitted_key(r))
    return r


def _submitted_key(r: Reimbursement) -> str:
    return f"reimbursement-submitted-{r.pk}"


def _settle_submitted_notice(r: Reimbursement, body: str) -> None:
    """The "says they paid you, confirm it" notice stops asking once the payment is answered."""
    Notification.objects.filter(user_id=r.recipient_id, dedupe_key=_submitted_key(r)).update(body=body, is_read=True)


def _locked(r: Reimbursement) -> Reimbursement:
    Trip.objects.select_for_update().get(pk=r.trip_id)
    return Reimbursement.objects.select_for_update().select_related("trip", "payer", "recipient").get(pk=r.pk)


@transaction.atomic
def confirm_reimbursement(r: Reimbursement, actor, note: str = "") -> Reimbursement:
    r = _locked(r)
    if actor.id != r.recipient_id:
        raise PermissionDenied("Only the person receiving the money can confirm it.")
    if r.status != Reimbursement.Status.AWAITING_CONFIRMATION:
        raise BusinessRuleError("This reimbursement is no longer awaiting confirmation.", code="not_pending")
    r.status = Reimbursement.Status.CONFIRMED
    r.responded_at = timezone.now()
    r.save(update_fields=["status", "responded_at"])
    _history(r, actor, PaymentConfirmation.Action.CONFIRMED, note)
    _settle_submitted_notice(r, "You confirmed you received it.")
    audit.record(actor, "reimbursement.confirmed", trip=r.trip, target=r, summary=f"confirmed receiving {r.amount} {r.trip.base_currency_id} from {r.payer.name}")
    notify([r.payer], Notification.Kind.REIMBURSEMENT_CONFIRMED, f"{r.recipient.name} confirmed your payment of {money_label(r.amount, r.trip.base_currency_id)}", trip=r.trip, link=f"/trips/{r.trip_id}/settlements", actor=actor)
    return r


@transaction.atomic
def reject_reimbursement(r: Reimbursement, actor, reason: str = "") -> Reimbursement:
    r = _locked(r)
    if actor.id != r.recipient_id:
        raise PermissionDenied("Only the person receiving the money can reject it.")
    if r.status != Reimbursement.Status.AWAITING_CONFIRMATION:
        raise BusinessRuleError("This reimbursement is no longer awaiting confirmation.", code="not_pending")
    r.status = Reimbursement.Status.REJECTED
    r.rejection_reason = reason[:300]
    r.responded_at = timezone.now()
    r.save(update_fields=["status", "rejection_reason", "responded_at"])
    _history(r, actor, PaymentConfirmation.Action.REJECTED, reason)
    _settle_submitted_notice(r, "You said you haven't received it.")
    audit.record(actor, "reimbursement.rejected", trip=r.trip, target=r, summary=f"rejected a payment of {r.amount} {r.trip.base_currency_id} from {r.payer.name}")
    notify([r.payer], Notification.Kind.REIMBURSEMENT_REJECTED, f"{r.recipient.name} hasn't received your {money_label(r.amount, r.trip.base_currency_id)}", body=reason or "They rejected the payment. Check with them and try again.", trip=r.trip, link=f"/trips/{r.trip_id}/settlements", actor=actor)
    return r


@transaction.atomic
def cancel_reimbursement(r: Reimbursement, actor) -> Reimbursement:
    r = _locked(r)
    if actor.id != r.payer_id:
        raise PermissionDenied("Only the person who submitted this payment can cancel it.")
    if r.status != Reimbursement.Status.AWAITING_CONFIRMATION:
        raise BusinessRuleError("Only payments awaiting confirmation can be cancelled.", code="not_pending")
    r.status = Reimbursement.Status.CANCELLED
    r.responded_at = timezone.now()
    r.save(update_fields=["status", "responded_at"])
    _history(r, actor, PaymentConfirmation.Action.CANCELLED)
    _settle_submitted_notice(r, f"{r.payer.name} cancelled it, so there's nothing to confirm.")
    audit.record(actor, "reimbursement.cancelled", trip=r.trip, target=r, summary=f"cancelled a payment of {r.amount} {r.trip.base_currency_id}")
    return r
