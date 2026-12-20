"""Trip financial analytics — every number shown in the UI is computed here.

Definitions (all in the trip's base currency, from each expense's stored rate):

* **Planned budget** – the trip's group budget.
* **Actual expenditure** – expenses with status PAID (money has reached vendors).
* **Pending vendor payments** – confirmed (PENDING) expenses not yet paid; OVERDUE is a subset.
* **Planned spending** – PLANNED estimates.
* **Expected expenditure** – actual + pending + planned. Each expense has exactly one
  status, so nothing is counted twice.
* **Forecast final expenditure** – expected plus a projection of *additional*
  day-to-day spending for the remaining days, based on the run-rate of paid,
  non-prebooked spending so far. Already-committed future day-to-day items are
  subtracted from the projection so they are not double-counted. Before the trip
  starts there is no run-rate, so the forecast equals expected; after it ends the
  forecast is actual + pending.
* Reimbursements are transfers between members and are never expenditure.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, Sum
from django.utils import timezone

from apps.core.money import ZERO, q
from apps.expenses.models import PREBOOKED_CATEGORIES, Expense, ExpenseCategory, SpendingGoal
from apps.settlements.services import compute_balances
from apps.trips.models import Trip

HUNDRED = Decimal(100)


def _sum(qs, field="base_amount") -> Decimal:
    return qs.aggregate(t=Sum(field))["t"] or ZERO


def fmt(amount: Decimal, currency: str) -> str:
    """Human-readable amount for messages, e.g. ``4,800.00 TWD``."""
    return f"{q(amount):,.2f} {currency}"


def jsonable(value):
    """Decimals -> strings (the API's money convention), recursively."""
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dict):
        return {k: jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [jsonable(v) for v in value]
    return value


def _pct(part: Decimal, whole: Decimal) -> Decimal | None:
    if not whole:
        return None
    return (part / whole * HUNDRED).quantize(Decimal("0.1"))


def trip_timeline(trip: Trip, today: date | None = None) -> dict:
    today = today or timezone.localdate()
    total = trip.duration_days
    if today < trip.start_date:
        elapsed = 0
    elif today > trip.end_date:
        elapsed = total
    else:
        elapsed = (today - trip.start_date).days + 1
    return {"today": today, "total_days": total, "elapsed_days": elapsed, "remaining_days": total - elapsed, "days_until_start": max(0, (trip.start_date - today).days)}


def status_totals(trip: Trip, today: date | None = None) -> dict:
    today = today or timezone.localdate()
    qs = Expense.objects.filter(trip=trip)
    actual = _sum(qs.filter(status=Expense.Status.PAID))
    pending_qs = qs.filter(status=Expense.Status.PENDING)
    overdue_qs = pending_qs.filter(payment_deadline__lt=today)
    planned = _sum(qs.filter(status=Expense.Status.PLANNED))
    pending = _sum(pending_qs)
    return {
        "actual": q(actual),
        "pending": q(pending),
        "pending_count": pending_qs.count(),
        "overdue": q(_sum(overdue_qs)),
        "overdue_count": overdue_qs.count(),
        "planned": q(planned),
        "expected": q(actual + pending + planned),
    }


def forecast(trip: Trip, totals: dict, timeline: dict) -> dict:
    today = timeline["today"]
    expected = totals["expected"]
    if timeline["elapsed_days"] == 0:
        return {"value": expected, "daily_run_rate": None, "projected_additional": ZERO,
                "method": "The trip hasn't started, so the forecast equals expected spending (paid + pending + planned)."}
    if timeline["remaining_days"] == 0:
        value = q(totals["actual"] + totals["pending"])
        return {"value": value, "daily_run_rate": None, "projected_additional": ZERO,
                "method": "The trip has ended, so the forecast is everything paid plus payments still pending."}

    paid_daily = _sum(
        Expense.objects.filter(trip=trip, status=Expense.Status.PAID, expense_date__gte=trip.start_date, expense_date__lte=today).exclude(category__in=PREBOOKED_CATEGORIES)
    )
    rate = paid_daily / timeline["elapsed_days"]
    future_committed = _sum(
        Expense.objects.filter(trip=trip, status__in=[Expense.Status.PLANNED, Expense.Status.PENDING], expense_date__gt=today).exclude(category__in=PREBOOKED_CATEGORIES)
    )
    projected = max(ZERO, rate * timeline["remaining_days"] - future_committed)
    return {
        "value": q(expected + projected),
        "daily_run_rate": q(rate),
        "projected_additional": q(projected),
        "method": (
            f"Expected spending plus {timeline['remaining_days']} remaining day(s) at the current day-to-day rate "
            f"({fmt(q(rate), trip.base_currency_id)}/day, excluding accommodation, flights and bookings), "
            "minus day-to-day costs already planned for those days."
        ),
    }


def category_breakdown(trip: Trip) -> list[dict]:
    rows = Expense.objects.filter(trip=trip).values("category", "status").annotate(total=Sum("base_amount"), n=Count("id"))
    agg: dict[str, dict] = {c.value: {"category": c.value, "label": c.label, "actual": ZERO, "expected": ZERO, "count": 0} for c in ExpenseCategory}
    for r in rows:
        a = agg[r["category"]]
        a["expected"] += r["total"]
        a["count"] += r["n"]
        if r["status"] == Expense.Status.PAID:
            a["actual"] += r["total"]
    total_expected = sum((a["expected"] for a in agg.values()), ZERO)
    out = []
    for a in agg.values():
        if a["count"] == 0:
            continue
        out.append({**a, "actual": q(a["actual"]), "expected": q(a["expected"]), "share": _pct(a["expected"], total_expected)})
    return sorted(out, key=lambda a: -a["expected"])


def daily_series(trip: Trip, timeline: dict) -> list[dict]:
    """Paid spending per day across the trip (plus pre-trip spending as one bucket)."""
    rows = Expense.objects.filter(trip=trip, status=Expense.Status.PAID).values("expense_date").annotate(total=Sum("base_amount"))
    by_day: dict[date, Decimal] = defaultdict(lambda: ZERO)
    before = ZERO
    after = ZERO
    for r in rows:
        d = r["expense_date"]
        if d < trip.start_date:
            before += r["total"]
        elif d > trip.end_date:
            after += r["total"]
        else:
            by_day[d] += r["total"]
    series = []
    cumulative = before
    if before:
        series.append({"date": None, "label": "Before trip", "amount": q(before), "cumulative": q(cumulative)})
    d = trip.start_date
    i = 1
    while d <= trip.end_date:
        cumulative += by_day[d]
        series.append({"date": d, "label": f"Day {i}", "amount": q(by_day[d]), "cumulative": q(cumulative), "is_future": d > timeline["today"]})
        d += timedelta(days=1)
        i += 1
    if after:
        cumulative += after
        series.append({"date": None, "label": "After trip", "amount": q(after), "cumulative": q(cumulative)})
    return series


def goals_progress(trip: Trip, categories: list[dict], totals: dict, fc: dict) -> list[dict]:
    by_cat = {c["category"]: c for c in categories}
    out = []
    for g in SpendingGoal.objects.filter(trip=trip):
        if g.category:
            current = by_cat.get(g.category, {}).get("actual", ZERO)
            expected = by_cat.get(g.category, {}).get("expected", ZERO)
        else:
            current, expected = totals["actual"], totals["expected"]
        out.append({
            "id": g.id, "category": g.category, "label": g.get_category_display() if g.category else "Whole trip",
            "target": q(g.amount), "current": q(current), "expected": q(expected),
            "remaining": q(g.amount - current), "utilisation": _pct(current, g.amount),
            "on_track": expected <= g.amount,
        })
    return out


def _budget(trip: Trip) -> Decimal:
    return Decimal(str(trip.budget or 0))


def health(trip: Trip, totals: dict, fc: dict, outstanding: Decimal) -> dict:
    budget = _budget(trip)
    flags = []
    if totals["overdue_count"]:
        flags.append({"level": "critical", "code": "overdue", "count": totals["overdue_count"], "amount": str(q(totals["overdue"])), "message": f"{totals['overdue_count']} vendor payment(s) overdue ({fmt(totals['overdue'], trip.base_currency_id)})."})
    if budget and fc["value"] > budget:
        flags.append({"level": "serious", "code": "forecast_over", "amount": str(q(fc["value"] - budget)), "message": f"Forecast exceeds the budget by {fmt(q(fc['value'] - budget), trip.base_currency_id)}."})
    elif budget and totals["expected"] > budget * Decimal("0.9"):
        flags.append({"level": "warning", "code": "near_budget", "message": "Expected spending is above 90% of the budget."})
    if outstanding > 0:
        flags.append({"level": "warning", "code": "outstanding", "amount": str(q(outstanding)), "message": f"{fmt(outstanding, trip.base_currency_id)} still to be reimbursed between members."})
    if totals["pending_count"]:
        flags.append({"level": "info", "code": "pending", "count": totals["pending_count"], "message": f"{totals['pending_count']} confirmed booking(s) still to be paid to vendors."})

    if not budget:
        state, label = "no_budget", "No budget set"
    elif fc["value"] > budget:
        state, label = "over", "Forecast over budget"
    elif fc["value"] > budget * Decimal("0.9"):
        state, label = "watch", "Close to budget"
    else:
        state, label = "on_track", "On track"
    return {"state": state, "label": label, "flags": flags}


def trip_summary(trip: Trip, today: date | None = None) -> dict:
    timeline = trip_timeline(trip, today)
    totals = status_totals(trip, timeline["today"])
    fc = forecast(trip, totals, timeline)
    balances = compute_balances(trip)
    outstanding = q(balances.outstanding_total)
    budget = q(_budget(trip))
    categories = category_breakdown(trip)

    days_for_avg = timeline["elapsed_days"] or None
    in_trip_paid = _sum(Expense.objects.filter(trip=trip, status=Expense.Status.PAID, expense_date__gte=trip.start_date, expense_date__lte=timeline["today"]))
    average_daily = q(in_trip_paid / days_for_avg) if days_for_avg else None

    allowance_days = timeline["remaining_days"] if timeline["elapsed_days"] else timeline["total_days"]
    left_for_daily = budget - totals["expected"]
    recommended_daily = q(max(ZERO, left_for_daily) / allowance_days) if budget and allowance_days else None

    return {
        "currency": trip.base_currency_id,
        "timeline": {k: v for k, v in timeline.items()},
        "budget": budget,
        "actual": totals["actual"],
        "pending": totals["pending"],
        "pending_count": totals["pending_count"],
        "overdue": totals["overdue"],
        "overdue_count": totals["overdue_count"],
        "planned": totals["planned"],
        "expected": totals["expected"],
        "forecast": fc["value"],
        "forecast_method": fc["method"],
        "daily_run_rate": fc["daily_run_rate"],
        "projected_additional": fc["projected_additional"],
        "remaining_budget": q(budget - totals["actual"]),
        "remaining_after_expected": q(budget - totals["expected"]),
        "forecast_overrun": q(max(ZERO, fc["value"] - budget)) if budget else ZERO,
        "budget_utilisation": _pct(totals["actual"], budget),
        "expected_utilisation": _pct(totals["expected"], budget),
        "forecast_utilisation": _pct(fc["value"], budget),
        "outstanding_reimbursements": outstanding,
        "awaiting_confirmation": q(balances.awaiting_total),
        "average_daily": average_daily,
        "recommended_daily_allowance": recommended_daily,
        "categories": categories,
        "health": health(trip, totals, fc, outstanding),
        "goals": goals_progress(trip, categories, totals, fc),
        "_balances": balances,
    }


def member_contributions(trip: Trip, balances=None) -> list[dict]:
    from apps.accounts.serializers import UserSummarySerializer

    balances = balances or compute_balances(trip)
    users = {m.user_id: m.user for m in trip.memberships.select_related("user__profile")}
    ids = set(users) | set(balances.paid_for_group) | set(balances.personal_share)
    from apps.accounts.models import User

    missing = ids - set(users)
    if missing:
        users.update({u.id: u for u in User.objects.filter(id__in=missing).select_related("profile")})
    out = []
    for uid in ids:
        paid = q(balances.paid_for_group.get(uid, ZERO))
        share = q(balances.personal_share.get(uid, ZERO))
        out.append({
            "user": UserSummarySerializer(users[uid]).data,
            "paid_for_group": paid,
            "personal_share": share,
            "paid_on_behalf_of_others": q(max(ZERO, paid - share)),
            "net_balance": q(balances.member_net.get(uid, ZERO)),
        })
    return sorted(out, key=lambda r: -r["personal_share"])


def insights(trip: Trip, summary: dict, members: list[dict]) -> list[dict]:
    """Deterministic, rule-based observations (not AI)."""
    cur = trip.base_currency_id
    out: list[dict] = []
    cats = summary["categories"]
    if cats:
        top = cats[0]
        out.append({"kind": "category", "title": f"{top['label']} is the biggest category", "detail": f"{top['share']}% of expected spending ({fmt(top['expected'], cur)})."})
    biggest = Expense.objects.filter(trip=trip).order_by("-base_amount").first()
    if biggest:
        out.append({"kind": "expense", "title": "Largest single expense", "detail": f"{biggest.description}: {fmt(q(biggest.base_amount), cur)} ({biggest.get_status_display().lower()})."})
    if summary["average_daily"] is not None and summary["recommended_daily_allowance"] is not None:
        avg, allow = summary["average_daily"], summary["recommended_daily_allowance"]
        if avg > allow:
            out.append({"kind": "pace", "title": "Spending faster than the budget allows", "detail": f"Averaging {fmt(avg, cur)}/day; the remaining budget supports about {fmt(allow, cur)}/day."})
        else:
            out.append({"kind": "pace", "title": "Daily pace is within budget", "detail": f"Averaging {fmt(avg, cur)}/day against an allowance of about {fmt(allow, cur)}/day."})
    elif summary["recommended_daily_allowance"] is not None:
        out.append({"kind": "pace", "title": "Daily allowance", "detail": f"After everything planned, about {fmt(summary['recommended_daily_allowance'], cur)}/day remains for the group."})
    if summary["planned"] > 0:
        out.append({"kind": "planned", "title": "Planned costs not yet committed", "detail": f"{fmt(summary['planned'], cur)} is still an estimate. Confirm or remove it to sharpen the forecast."})
    fronted = [m for m in members if m["paid_on_behalf_of_others"] > 0]
    if fronted:
        m = max(fronted, key=lambda r: r["paid_on_behalf_of_others"])
        out.append({"kind": "fronting", "title": f"{m['user']['name']} has fronted the most for others", "detail": f"Paid {fmt(m['paid_on_behalf_of_others'], cur)} beyond their own share. This is money owed back, not extra spending."})
    if summary["outstanding_reimbursements"] > 0:
        out.append({"kind": "settle", "title": "Balances to settle", "detail": f"{fmt(summary['outstanding_reimbursements'], cur)} is still owed between members."})
    return out


def trip_card_finance(trip: Trip) -> dict:
    totals = status_totals(trip)
    balances = compute_balances(trip)
    return {"id": trip.id, "actual": totals["actual"], "expected": totals["expected"], "outstanding": q(balances.outstanding_total), "pending": totals["pending"], "_balances": balances}
