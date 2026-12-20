"""Expense lifecycle business logic. All writes run inside database transactions."""

from __future__ import annotations

from apps.core.money import label as money_label

import logging

from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.core import audit
from apps.core.money import q
from apps.currencies.services import RateUnavailable, resolve_rate
from apps.notifications.models import Notification
from apps.notifications.services import clear_stale_deadline_reminders, notify, trip_members
from apps.trips.models import Trip

from .models import Expense, ExpenseSplit, VendorPayment
from .splitting import SplitError, base_shares, compute_shares

RATE_PLACES = Decimal("0.0000000001")
logger = logging.getLogger(__name__)


def _delete_file(field) -> None:
    """Remove a stored file; a locked/missing file must not fail the request."""
    try:
        field.delete(save=False)
    except OSError:
        logger.warning("Could not delete stored file %s", field.name, exc_info=True)


def _resolve_rate(trip: Trip, currency_code: str, user, manual_rate) -> tuple[Decimal, str, object]:
    """Returns (rate into the trip base currency, source, when the rate was valid)."""
    if currency_code == trip.base_currency_id:
        return Decimal(1), "IDENTITY", None
    if manual_rate is not None:
        return Decimal(manual_rate), "MANUAL", timezone.now()
    try:
        r = resolve_rate(currency_code, trip.base_currency_id, user)
    except RateUnavailable as exc:
        raise serializers.ValidationError({"exchange_rate": [str(exc) + " Enter the rate manually."]})
    return r.rate.quantize(RATE_PLACES), r.source, r.as_of or timezone.now()


def _set_home_rate(expense: Expense, trip: Trip, user) -> None:
    """Record the rate into the home currency (SGD) as of now; never invent one."""
    home = settings.HOME_CURRENCY
    expense.home_currency = home
    if expense.currency_id == home:
        expense.home_rate, expense.home_rate_source, expense.home_rate_as_of = Decimal(1), "IDENTITY", None
    elif trip.base_currency_id == home:
        expense.home_rate, expense.home_rate_source, expense.home_rate_as_of = expense.exchange_rate, expense.rate_source, expense.rate_as_of
    else:
        try:
            r = resolve_rate(expense.currency_id, home, user)
        except RateUnavailable:
            expense.home_rate, expense.home_rate_source, expense.home_rate_as_of = None, "", None
        else:
            expense.home_rate, expense.home_rate_source, expense.home_rate_as_of = r.rate.quantize(RATE_PLACES), r.source, r.as_of or timezone.now()


def _apply_splits(expense: Expense, method: str, entries: list[dict]) -> None:
    try:
        shares = compute_shares(expense.amount, method, entries)
    except SplitError as exc:
        raise serializers.ValidationError({exc.field: [str(exc)]})
    bases = base_shares(expense.base_amount, shares)
    expense.splits.all().delete()
    ExpenseSplit.objects.bulk_create(
        [ExpenseSplit(expense=expense, user_id=s.user_id, share_amount=s.amount, base_share_amount=b, percentage=s.percentage) for s, b in zip(shares, bases)]
    )


def _sync_vendor_payment(expense: Expense, actor, method: str = "", paid_at=None) -> None:
    """Keep the VendorPayment ledger in step with the PAID status."""
    active = expense.vendor_payments.filter(reversed=False)
    if expense.status == Expense.Status.PAID:
        if not active.exists():
            VendorPayment.objects.create(
                expense=expense, paid_by=expense.payer, amount=expense.amount, currency_id=expense.currency_id,
                method=method or expense.payment_method, paid_at=paid_at or expense.paid_at or timezone.now(), recorded_by=actor,
            )
        else:
            active.update(paid_by=expense.payer, amount=expense.amount, currency_id=expense.currency_id)
    else:
        active.update(reversed=True)


def _participants(expense: Expense):
    return [s.user for s in expense.splits.select_related("user")]


@transaction.atomic
def create_expense(trip: Trip, actor, data: dict) -> Expense:
    Trip.objects.select_for_update().filter(pk=trip.pk).first()  # serialise balance-affecting writes per trip
    receipt = data.pop("receipt", None)
    data.pop("remove_receipt", None)
    entries = data.pop("splits")
    manual_rate = data.pop("exchange_rate", None)
    currency = data["currency"]
    rate, source, rate_as_of = _resolve_rate(trip, currency.code, actor, manual_rate)

    expense = Expense(trip=trip, created_by=actor, modified_by=actor, exchange_rate=rate, rate_source=source, rate_as_of=rate_as_of, **data)
    expense.amount = q(expense.amount)
    expense.base_amount = q(expense.amount * rate)
    _set_home_rate(expense, trip, actor)
    if expense.status == Expense.Status.PAID and not expense.paid_at:
        expense.paid_at = timezone.now()
    if receipt:
        expense.receipt = receipt
    expense.save()
    _apply_splits(expense, expense.split_method, entries)
    _sync_vendor_payment(expense, actor)

    audit.record(actor, "expense.created", trip=trip, target=expense, summary=f"added {expense.description} ({expense.amount} {expense.currency_id})")
    link = f"/trips/{trip.id}/expenses/transactions?expense={expense.id}"
    participant_ids = set()
    for split in expense.splits.select_related("user"):
        participant_ids.add(split.user_id)
        notify(
            [split.user],
            Notification.Kind.EXPENSE_ASSIGNED,
            f"You're part of “{expense.description}”",
            body=f"Your share: {money_label(split.share_amount, expense.currency_id)} · added by {actor.name}",
            trip=trip, link=link, actor=actor,
        )
    notify(
        [m for m in trip_members(trip) if m.id not in participant_ids],
        Notification.Kind.EXPENSE_NEW,
        f"New expense: {expense.description}",
        body=f"{money_label(expense.amount, expense.currency_id)} · added by {actor.name}",
        trip=trip, link=link, actor=actor,
    )
    return expense


@transaction.atomic
def update_expense(expense: Expense, actor, data: dict) -> Expense:
    Trip.objects.select_for_update().filter(pk=expense.trip_id).first()
    expense = Expense.objects.select_for_update().get(pk=expense.pk)
    trip = expense.trip
    receipt = data.pop("receipt", None)
    remove_receipt = data.pop("remove_receipt", False)
    entries = data.pop("splits", None)
    manual_rate = data.pop("exchange_rate", None)

    old_status = expense.status
    currency_changed = "currency" in data and data["currency"].code != expense.currency_id
    amount_changed = "amount" in data and q(data["amount"]) != expense.amount

    for key, value in data.items():
        setattr(expense, key, value)

    # Historical rate is kept unless the currency changes or a new rate is supplied.
    if manual_rate is not None or currency_changed:
        expense.exchange_rate, expense.rate_source, expense.rate_as_of = _resolve_rate(trip, expense.currency_id, actor, manual_rate)
        _set_home_rate(expense, trip, actor)
    expense.amount = q(expense.amount)
    expense.base_amount = q(expense.amount * expense.exchange_rate)

    if expense.status == Expense.Status.PAID and old_status != Expense.Status.PAID:
        expense.paid_at = timezone.now()
    elif expense.status != Expense.Status.PAID:
        expense.paid_at = None

    if remove_receipt and expense.receipt:
        _delete_file(expense.receipt)
        expense.receipt = None
    if receipt:
        if expense.receipt:
            _delete_file(expense.receipt)
        expense.receipt = receipt
    expense.modified_by = actor
    expense.save()

    if entries is not None or amount_changed or currency_changed or manual_rate is not None or "split_method" in data:
        if entries is None:
            entries = [{"user": s.user_id, "amount": str(s.share_amount), "percentage": str(s.percentage) if s.percentage is not None else None} for s in expense.splits.all()]
        _apply_splits(expense, expense.split_method, entries)
    _sync_vendor_payment(expense, actor)

    audit.record(actor, "expense.updated", trip=trip, target=expense, summary=f"updated {expense.description}", data={"status": [old_status, expense.status]})
    notify(
        _participants(expense) + ([expense.payer] if expense.payer else []),
        Notification.Kind.EXPENSE_UPDATED,
        f"“{expense.description}” was updated",
        body=f"by {actor.name}",
        trip=trip, link=f"/trips/{trip.id}/expenses/transactions?expense={expense.id}", actor=actor,
    )
    clear_stale_deadline_reminders(expense)
    return expense


@transaction.atomic
def set_status(expense: Expense, actor, status: str, method: str = "", paid_at=None) -> Expense:
    Trip.objects.select_for_update().filter(pk=expense.trip_id).first()
    expense = Expense.objects.select_for_update().get(pk=expense.pk)
    if status in (Expense.Status.PAID, Expense.Status.PENDING) and expense.payer_id is None:
        raise serializers.ValidationError({"payer": ["Set a main payer before changing the status."]})
    old = expense.status
    expense.status = status
    if status == Expense.Status.PAID:
        expense.paid_at = paid_at or timezone.now()
        if method:
            expense.payment_method = method
    else:
        expense.paid_at = None
    expense.modified_by = actor
    expense.save()
    clear_stale_deadline_reminders(expense)
    _sync_vendor_payment(expense, actor, method, paid_at)
    audit.record(actor, "expense.status", trip=expense.trip, target=expense, summary=f"marked {expense.description} as {expense.get_status_display().lower()}", data={"from": old, "to": status})
    if old != status:
        notify(
            _participants(expense),
            Notification.Kind.EXPENSE_UPDATED,
            f"“{expense.description}” is now {expense.get_status_display().lower()}",
            body=f"by {actor.name}",
            trip=expense.trip, link=f"/trips/{expense.trip_id}/expenses/transactions?expense={expense.id}", actor=actor,
        )
    return expense


@transaction.atomic
def delete_expense(expense: Expense, actor) -> None:
    Trip.objects.select_for_update().filter(pk=expense.trip_id).first()
    trip = expense.trip
    desc = expense.description
    if expense.receipt:
        _delete_file(expense.receipt)
    clear_stale_deadline_reminders(expense, deleted=True)
    expense.delete()
    audit.record(actor, "expense.deleted", trip=trip, summary=f"deleted {desc}")
