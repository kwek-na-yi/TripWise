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
        days = (exp.payment_deadline - today).days
        when = "today" if days == 0 else "tomorrow" if days == 1 else f"in {days} days" if days > 0 else f"{-days} day{'s' if days < -1 else ''} ago"
        title = f"Payment overdue: {exp.description}" if overdue else f"Payment due {when}: {exp.description}"
        body = f"{q(exp.amount):,} {exp.currency_id} · deadline {exp.payment_deadline:%d %b %Y}" + (f" ({when})" if overdue else "") + (" · no payer assigned yet" if not exp.payer_id else "")
        notify(recipients, kind, title, body=body, trip=exp.trip, link=f"/trips/{exp.trip_id}/expenses/transactions?expense={exp.id}", dedupe_key=f"deadline:{exp.id}:{kind}:{exp.payment_deadline:%Y%m%d}")
    return reminders.count() - before
