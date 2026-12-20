from __future__ import annotations

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from apps.core import audit
from apps.core.email import send_email
from apps.core.exceptions import BusinessRuleError
from apps.notifications.models import Notification
from apps.notifications.services import notify, trip_members

from .models import CODE_TTL, EMAIL_INVITE_TTL, Trip, TripInvitation, TripMembership, generate_code

Role = TripMembership.Role


@transaction.atomic
def create_trip(user, validated_data) -> Trip:
    trip = Trip.objects.create(created_by=user, **validated_data)
    TripMembership.objects.create(trip=trip, user=user, role=Role.ADMIN)
    audit.record(user, "trip.created", trip=trip, target=trip, summary=f"created the trip {trip.name}")
    return trip


def add_member(trip: Trip, user, *, via: str, actor=None) -> TripMembership:
    with transaction.atomic():
        membership, created = TripMembership.objects.get_or_create(trip=trip, user=user, defaults={"role": Role.MEMBER})
    if created:
        audit.record(user, "member.joined", trip=trip, target=membership, summary=f"joined the trip via {via}")
        notify(
            trip_members(trip, exclude=user),
            Notification.Kind.MEMBER_JOINED,
            f"{user.name} joined {trip.name}",
            trip=trip,
            link=f"/trips/{trip.id}",
            actor=user,
        )
    return membership


@transaction.atomic
def generate_invite_code(trip: Trip, actor) -> TripInvitation:
    # Only one active code per trip: revoke any previous pending codes.
    TripInvitation.objects.filter(trip=trip, kind=TripInvitation.Kind.CODE, status=TripInvitation.Status.PENDING).update(status=TripInvitation.Status.REVOKED)
    for _ in range(10):
        try:
            with transaction.atomic():
                invite = TripInvitation.objects.create(
                    trip=trip, kind=TripInvitation.Kind.CODE, code=generate_code(), created_by=actor, expires_at=timezone.now() + CODE_TTL
                )
            break
        except IntegrityError:  # astronomically unlikely code collision
            continue
    else:  # pragma: no cover
        raise BusinessRuleError("Could not generate a unique code. Please try again.")
    audit.record(actor, "invite.code_generated", trip=trip, target=invite, summary="generated an invitation code")
    return invite


def join_with_code(user, code: str) -> TripMembership:
    with transaction.atomic():
        invite = TripInvitation.objects.select_for_update().select_related("trip").filter(code=code, kind=TripInvitation.Kind.CODE).first()
        if invite is None:
            raise BusinessRuleError("That invitation code isn't valid.", code="invalid_code")
        if invite.status != TripInvitation.Status.PENDING:
            raise BusinessRuleError("That invitation code is no longer active. Ask a trip admin for a new one.", code="code_inactive")
        if invite.is_expired:
            raise BusinessRuleError("That invitation code has expired. Codes are valid for 30 minutes.", code="code_expired")
        if TripMembership.objects.filter(trip=invite.trip, user=user).exists():
            raise BusinessRuleError("You're already a member of this trip.", code="already_member")
        invite.use_count += 1
        invite.save(update_fields=["use_count"])
    return add_member(invite.trip, user, via="invitation code")


def invite_by_email(trip: Trip, actor, email: str) -> TripInvitation:
    if TripMembership.objects.filter(trip=trip, user__email__iexact=email).exists():
        raise BusinessRuleError("That person is already a member of this trip.", code="already_member")
    with transaction.atomic():
        TripInvitation.objects.filter(trip=trip, kind=TripInvitation.Kind.EMAIL, email__iexact=email, status=TripInvitation.Status.PENDING).update(status=TripInvitation.Status.REVOKED)
        invite = TripInvitation.objects.create(trip=trip, kind=TripInvitation.Kind.EMAIL, email=email, created_by=actor, expires_at=timezone.now() + EMAIL_INVITE_TTL)
    link = f"{settings.FRONTEND_URL}/invite/{invite.token}"
    days = EMAIL_INVITE_TTL.days
    invite.email_sent = send_email(
        "trip_invitation", email,
        {
            "inviter": actor.name, "trip_name": trip.name, "destination": trip.destination, "email": email,
            "dates": f"{trip.start_date:%d %b} – {trip.end_date:%d %b %Y}" if trip.start_date and trip.end_date else "",
            "action_url": link, "action_label": "View invitation", "valid_for": f"{days} day{'' if days == 1 else 's'}",
        },
        subject=f"{actor.name} invited you to {trip.name} on TripWise",
    )
    from apps.accounts.models import User

    existing = User.objects.filter(email__iexact=email).first()
    if existing:
        notify([existing], Notification.Kind.INVITATION, f"{actor.name} invited you to {trip.name}", body=f"Trip to {trip.destination}", link=f"/invite/{invite.token}", actor=actor)
    audit.record(actor, "invite.email_sent", trip=trip, target=invite, summary=f"invited {email}")
    return invite


def accept_email_invite(user, invite: TripInvitation) -> TripMembership:
    with transaction.atomic():
        invite = TripInvitation.objects.select_for_update().select_related("trip").get(pk=invite.pk)
        if invite.email.lower() != user.email.lower():
            raise PermissionDenied("This invitation was sent to a different email address.")
        if invite.status != TripInvitation.Status.PENDING:
            raise BusinessRuleError("This invitation has already been used or was revoked.", code="invite_inactive")
        if invite.is_expired:
            raise BusinessRuleError("This invitation has expired. Ask a trip admin to send a new one.", code="invite_expired")
        invite.status = TripInvitation.Status.ACCEPTED
        invite.accepted_by = user
        invite.accepted_at = timezone.now()
        invite.use_count += 1
        invite.save(update_fields=["status", "accepted_by", "accepted_at", "use_count"])
    return add_member(invite.trip, user, via="email invitation")


def change_role(trip: Trip, actor_membership: TripMembership, target: TripMembership, role: str) -> TripMembership:
    if not actor_membership.is_admin:
        raise PermissionDenied("Only trip admins can change roles.")
    if target.role == Role.ADMIN and role != Role.ADMIN and trip.memberships.filter(role=Role.ADMIN).count() <= 1:
        raise BusinessRuleError("A trip needs at least one admin. Promote someone else first.", code="last_admin")
    old = target.role
    target.role = role
    target.save(update_fields=["role"])
    audit.record(actor_membership.user, "member.role_changed", trip=trip, target=target, summary=f"changed {target.user.name}'s role to {target.get_role_display()}", data={"from": old, "to": role})
    return target


def remove_member(trip: Trip, actor_membership: TripMembership, target: TripMembership) -> None:
    leaving = actor_membership.pk == target.pk
    if not leaving:
        if not actor_membership.is_manager:
            raise PermissionDenied("Only trip admins and co-admins can remove members.")
        if target.is_manager and not actor_membership.is_admin:
            raise PermissionDenied("Only trip admins can remove other admins or co-admins.")
    if target.role == Role.ADMIN and trip.memberships.filter(role=Role.ADMIN).count() <= 1:
        raise BusinessRuleError("The last admin can't leave. Promote another member to admin first, or delete the trip.", code="last_admin")
    check_member_can_leave(trip, target.user)
    name = target.user.name
    target.delete()
    audit.record(actor_membership.user, "member.left" if leaving else "member.removed", trip=trip, summary=("left the trip" if leaving else f"removed {name}"))


def check_member_can_leave(trip: Trip, user) -> None:
    """Hook: blocked when the member still has unsettled balances (see settlements)."""
    try:
        from apps.settlements.services import member_has_open_balance
    except ImportError:  # settlements not installed
        return
    if member_has_open_balance(trip, user):
        raise BusinessRuleError("This member still has unsettled balances. Settle up before leaving the trip.", code="open_balance")
