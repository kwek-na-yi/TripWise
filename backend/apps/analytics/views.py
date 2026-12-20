from datetime import timedelta
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.serializers import UserSummarySerializer
from apps.core.money import ZERO, q
from apps.core.permissions import TripScopedMixin
from apps.currencies.services import RateUnavailable, resolve_rate
from apps.expenses.models import Expense, ExpenseSplit
from apps.itinerary.models import ItineraryDay
from apps.trips.models import AuditLog, TripInvitation
from apps.trips.serializers import AuditLogSerializer, InvitationPreviewSerializer, TripSerializer
from apps.trips.views import trips_for

from . import services


def _itinerary_summary(trip_id: int, today) -> dict:
    """How much is planned, and the first day from today on with nothing planned (for honest empty states)."""
    from apps.itinerary.models import ItineraryStop
    from apps.trips.models import Trip

    from datetime import timedelta

    trip = Trip.objects.only("start_date", "end_date").get(pk=trip_id)
    # Day rows are created lazily, so walk the dates: a date with no row has nothing planned either.
    busy = set(ItineraryStop.objects.filter(day__trip_id=trip_id).values_list("day__date", flat=True))
    ids = dict(ItineraryDay.objects.filter(trip_id=trip_id).values_list("date", "id"))
    open_day = None
    d = max(today, trip.start_date)
    while d <= trip.end_date:
        if d not in busy:
            open_day = {"id": ids.get(d), "date": d, "index": (d - trip.start_date).days + 1, "is_today": d == today}
            break
        d += timedelta(days=1)
    return {"planned": ItineraryStop.objects.filter(day__trip_id=trip_id).count(), "open_day": open_day}


def _next_up(trip_id: int, today, limit: int = 4) -> dict | None:
    """The next itinerary day with unvisited plans (today first), for the dashboard."""
    day = (
        ItineraryDay.objects.filter(trip_id=trip_id, date__gte=today, stops__visited=False)
        .order_by("date").distinct().first()
    )
    if not day:
        return None
    stops = day.stops.filter(visited=False).select_related("location").order_by("position")
    total = stops.count()
    return {
        "day_id": day.id,
        "date": day.date,
        "is_today": day.date == today,
        "title": day.title,
        "remaining": total,
        "stops": [
            {"id": s.id, "title": s.title, "kind": s.kind, "start_time": s.start_time.strftime("%H:%M") if s.start_time else None,
             "duration_minutes": s.duration_minutes, "place": s.location.name if s.location else ""}
            for s in stops[:limit]
        ],
    }


def _public(summary: dict) -> dict:
    return {k: v for k, v in summary.items() if not k.startswith("_")}


class TripAnalyticsView(TripScopedMixin, APIView):
    """Everything the Expense Overview, Insights and Analytics pages need."""

    def get(self, request, trip_id):
        trip = self.trip
        summary = services.trip_summary(trip)
        members = services.member_contributions(trip, summary["_balances"])
        timeline = services.trip_timeline(trip)
        me = next((m for m in members if m["user"]["id"] == request.user.id), None)
        balances = summary["_balances"]
        return Response(services.jsonable({
            **_public(summary),
            "daily": services.daily_series(trip, timeline),
            "members": members,
            "insights": services.insights(trip, summary, members),
            "me": {
                "personal_share": me["personal_share"] if me else ZERO,
                "paid_for_group": me["paid_for_group"] if me else ZERO,
                "owe": q(sum((p.remaining for p in balances.pairs if p.debtor_id == request.user.id and p.remaining > 0), ZERO)),
                "owed": q(sum((p.remaining for p in balances.pairs if p.creditor_id == request.user.id and p.remaining > 0), ZERO)),
                "upcoming_share": q(
                    ExpenseSplit.objects.filter(expense__trip=trip, user=request.user, expense__status__in=[Expense.Status.PLANNED, Expense.Status.PENDING]).aggregate(t=Sum("base_share_amount"))["t"] or ZERO
                ),
            },
        }))


class OverviewView(APIView):
    """Global overview across all of the user's trips."""

    def get(self, request):
        user = request.user
        home = getattr(getattr(user, "profile", None), "home_currency_id", None) or "SGD"
        today = timezone.localdate()
        trips = list(trips_for(user).order_by("start_date"))
        ctx = {"request": request}

        rate_cache: dict[str, Decimal | None] = {}

        def to_home(amount: Decimal, cur: str) -> Decimal | None:
            if cur not in rate_cache:
                try:
                    rate_cache[cur] = resolve_rate(cur, home, user).rate
                except RateUnavailable:
                    rate_cache[cur] = None
            r = rate_cache[cur]
            return None if r is None else amount * r

        trip_rows = []
        owe_home = owed_home = share_home = ZERO
        unconverted = []
        converted = False  # any amount converted from another currency, so totals are estimates
        for t in trips:
            fin = services.trip_card_finance(t)
            b = fin.pop("_balances")
            owe = sum((p.remaining for p in b.pairs if p.debtor_id == user.id and p.remaining > 0), ZERO)
            owed = sum((p.remaining for p in b.pairs if p.creditor_id == user.id and p.remaining > 0), ZERO)
            share = b.personal_share.get(user.id, ZERO)
            for val, acc in ((owe, "owe"), (owed, "owed"), (share, "share")):
                conv = to_home(val, t.base_currency_id)
                if conv is None:
                    if t.base_currency_id not in unconverted:
                        unconverted.append(t.base_currency_id)
                    continue
                if val and t.base_currency_id != home:
                    converted = True
                if acc == "owe":
                    owe_home += conv
                elif acc == "owed":
                    owed_home += conv
                else:
                    share_home += conv
            trip_rows.append({
                "trip": TripSerializer(t, context=ctx).data,
                "finance": {
                    "currency": t.base_currency_id, "budget": q(services._budget(t)), "actual": fin["actual"], "expected": fin["expected"],
                    "pending": fin["pending"], "outstanding": fin["outstanding"], "my_owe": q(owe), "my_owed": q(owed), "my_share": q(share),
                    "budget_utilisation": services._pct(fin["actual"], services._budget(t)),
                },
            })

        trip_ids = [t.id for t in trips]
        deadlines = (
            Expense.objects.filter(trip_id__in=trip_ids, status=Expense.Status.PENDING, payment_deadline__isnull=False, payment_deadline__lte=today + timedelta(days=14))
            .select_related("trip", "currency", "payer__profile")
            .order_by("payment_deadline")[:10]
        )
        activity = AuditLog.objects.filter(trip_id__in=trip_ids).select_related("actor__profile", "trip").order_by("-created_at")[:12]
        invitations = TripInvitation.objects.filter(
            kind=TripInvitation.Kind.EMAIL, email__iexact=user.email, status=TripInvitation.Status.PENDING, expires_at__gt=timezone.now()
        ).select_related("trip", "created_by__profile")

        upcoming = [r for r in trip_rows if r["trip"]["status"] == "UPCOMING"]
        active = [r for r in trip_rows if r["trip"]["status"] == "ONGOING"]
        next_trip = (active or upcoming or [None])[0]
        return Response(services.jsonable({
            "home_currency": home,
            "counts": {"total": len(trips), "ongoing": len(active), "upcoming": len(upcoming), "completed": len(trip_rows) - len(active) - len(upcoming)},
            "personal": {
                "currency": home, "owe": q(owe_home), "owed": q(owed_home), "net": q(owed_home - owe_home), "total_share": q(share_home),
                "unconverted_currencies": unconverted,
                "converted": converted,
                "rate_note": "Converted to your home currency at today's rate (or your own saved rate, if you set one).",
            },
            "trips": trip_rows,
            "next_trip": next_trip,
            "next_up": _next_up(next_trip["trip"]["id"], today) if next_trip else None,
            "itinerary_summary": _itinerary_summary(next_trip["trip"]["id"], today) if next_trip else None,
            "deadlines": [
                {
                    "id": e.id, "trip": {"id": e.trip_id, "name": e.trip.name}, "description": e.description, "amount": e.amount, "currency": e.currency_id,
                    "base_amount": e.base_amount, "base_currency": e.trip.base_currency_id, "payment_deadline": e.payment_deadline,
                    "overdue": e.payment_deadline < today, "days_left": (e.payment_deadline - today).days,
                    "payer": UserSummarySerializer(e.payer).data if e.payer else None,
                }
                for e in deadlines
            ],
            "activity": [{**AuditLogSerializer(a).data, "trip": {"id": a.trip_id, "name": a.trip.name if a.trip else ""}} for a in activity],
            "invitations": InvitationPreviewSerializer(invitations, many=True).data,
        }))
