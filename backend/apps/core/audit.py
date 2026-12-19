from __future__ import annotations

from typing import Any


def record(actor, action: str, *, trip=None, target=None, summary: str = "", data: dict[str, Any] | None = None):
    """Write an audit entry (see ``apps.trips.models.AuditLog``).

    ``target`` may be any model instance. Audit entries also power the
    "recent activity" feeds.
    """
    from apps.trips.models import AuditLog

    return AuditLog.objects.create(
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        trip=trip,
        action=action,
        target_type=target.__class__.__name__ if target is not None else "",
        target_id=str(getattr(target, "pk", "")) if target is not None else "",
        summary=summary[:255],
        data=data or {},
    )
