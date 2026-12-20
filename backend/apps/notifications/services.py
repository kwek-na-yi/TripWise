from __future__ import annotations

from typing import Iterable

from .models import Notification


def notify(recipients: Iterable, kind: str, title: str, *, body: str = "", trip=None, link: str = "", actor=None, dedupe_key: str | None = None) -> list[Notification]:
    """Create one notification per recipient, skipping the actor themself.

    ``dedupe_key`` makes the call idempotent per user (used for deadline reminders).
    """
    seen: set[int] = set()
    rows = []
    for user in recipients:
        if user is None or user.pk in seen or (actor is not None and user.pk == actor.pk):
            continue
        seen.add(user.pk)
        rows.append(
            Notification(
                user=user,
                trip=trip,
                actor=actor if getattr(actor, "is_authenticated", False) else None,
                kind=kind,
                title=title[:160],
                body=body[:500],
                link=link,
                dedupe_key=dedupe_key,
            )
        )
    if not rows:
        return []
    return Notification.objects.bulk_create(rows, ignore_conflicts=dedupe_key is not None)


def trip_members(trip, exclude=None):
    qs = trip.members.all()
    if exclude is not None:
        qs = qs.exclude(pk=exclude.pk)
    return list(qs)


DUE_SOON_DAYS = 2


def deadline_reminders(user=None, today=None) -> int:
    """Create PAYMENT_DUE_SOON / PAYMENT_OVERDUE reminders for pending expenses.

    The responsible person is the expense's payer; when no payer is set yet, every
    participant in the split is reminded. Reminders are deduplicated per expense,
    kind and deadline, so moving a deadline produces a fresh reminder while repeated
    calls are no-ops. Pass ``user`` to only generate that user's reminders (used
    lazily when they open the app, so no scheduler is required).
    """
    from datetime import timedelta

    from django.db.models import Q
    from django.utils import timezone

    from apps.core.money import q
    from apps.expenses.models import Expense

    today = today or timezone.localdate()
    qs = Expense.objects.filter(status=Expense.Status.PENDING, payment_deadline__isnull=False, payment_deadline__lte=today + timedelta(days=DUE_SOON_DAYS)).select_related("trip", "payer", "currency").prefetch_related("splits__user")
    if user is not None:
        qs = qs.filter(Q(payer=user) | Q(payer__isnull=True, splits__user=user), trip__members=user).distinct()
    reminders = Notification.objects.filter(dedupe_key__startswith="deadline:")
    _purge_stale_reminders(reminders if user is None else reminders.filter(user=user))
    before = reminders.count()
    for exp in qs:
        overdue = exp.payment_deadline < today
        kind = Notification.Kind.PAYMENT_OVERDUE if overdue else Notification.Kind.PAYMENT_DUE_SOON
        recipients = [exp.payer] if exp.payer_id else [s.user for s in exp.splits.all()]
        if user is not None:
            recipients = [r for r in recipients if r.pk == user.pk]
        recipients = [r for r in recipients if exp.trip.members.filter(pk=r.pk).exists()]
        if not recipients:
            continue
        # Stored text is read later, so it names the date rather than "tomorrow" (which goes stale).
        due = f"{exp.payment_deadline:%a} {exp.payment_deadline.day} {exp.payment_deadline:%b}"
        title = f"Payment overdue: {exp.description}" if overdue else f"Payment due {due}: {exp.description}"
        body = f"{q(exp.amount):,} {exp.currency_id} · deadline {exp.payment_deadline.day} {exp.payment_deadline:%b %Y}" + (" · no payer assigned yet" if not exp.payer_id else "")
        notify(recipients, kind, title, body=body, trip=exp.trip, link=f"/trips/{exp.trip_id}/expenses/transactions?expense={exp.id}", dedupe_key=f"deadline:{exp.id}:{kind}:{exp.payment_deadline:%Y%m%d}")
    return reminders.count() - before


def _purge_stale_reminders(reminders) -> None:
    """Remove reminders whose expense is gone, no longer pending, or has a different deadline.

    Expense changes clear their own reminders (clear_stale_deadline_reminders); this also tidies
    any left from before that existed. Runs with the lazy reminder check, so it costs one query.
    """
    from apps.expenses.models import Expense

    keys = list(reminders.values_list("id", "dedupe_key"))
    if not keys:
        return
    ids = {int(k.split(":")[1]) for _, k in keys if k.count(":") >= 3 and k.split(":")[1].isdigit()}
    live = {e.id: e for e in Expense.objects.filter(id__in=ids).only("id", "status", "payment_deadline")}
    stale = []
    for nid, key in keys:
        parts = key.split(":")
        e = live.get(int(parts[1])) if len(parts) >= 4 and parts[1].isdigit() else None
        if e is None or e.status != Expense.Status.PENDING or not e.payment_deadline or parts[3] != f"{e.payment_deadline:%Y%m%d}":
            stale.append(nid)
    if stale:
        Notification.objects.filter(id__in=stale).delete()


def clear_stale_deadline_reminders(expense, deleted: bool = False) -> int:
    """Remove payment reminders that are no longer true for this expense.

    A "Payment overdue" reminder must not outlive the debt: once the expense is paid, moved back
    to planned, deleted or given a new deadline, the old reminders are removed (a new deadline
    gets its own reminder in due course). Returns how many were removed.
    """
    stale = Notification.objects.filter(dedupe_key__startswith=f"deadline:{expense.pk}:")
    if not deleted and expense.status == expense.Status.PENDING and expense.payment_deadline:
        stale = stale.exclude(dedupe_key__endswith=f":{expense.payment_deadline:%Y%m%d}")
    removed, _ = stale.delete()
    return removed
