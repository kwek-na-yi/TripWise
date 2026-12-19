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
