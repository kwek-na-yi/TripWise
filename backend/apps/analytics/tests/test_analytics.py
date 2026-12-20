from datetime import timedelta
from decimal import Decimal

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.analytics import services
from apps.core.testing import make_trip, make_user
from apps.expenses.models import SpendingGoal

D = Decimal


class AnalyticsTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.today = timezone.localdate()

    def trip(self, start_offset=30, days=7, budget="10000"):
        return make_trip(self.alice, self.bob, base="TWD", budget=budget, start=self.today + timedelta(days=start_offset), days=days)

    def add(self, trip, amount, status="PAID", category="FOOD", payer=None, people=None, on=None, **extra):
        payer = payer or self.alice
        self.client.force_authenticate(payer)
        body = {
            "description": f"{category} {amount}", "status": status, "amount": amount, "currency": "TWD", "category": category,
            "split_method": "EQUAL", "splits": [{"user": u.id} for u in (people or [self.alice, self.bob])],
            "expense_date": (on or self.today).isoformat(), **extra,
        }
        if status != "PLANNED":
            body["payer"] = payer.id
        res = self.client.post(f"/api/trips/{trip.id}/expenses/", body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_status_totals_no_double_counting(self):
        t = self.trip()
        self.add(t, "1000", "PAID")
        self.add(t, "2000", "PENDING", category="ACCOMMODATION", payment_deadline=(self.today - timedelta(days=1)).isoformat())
        self.add(t, "500", "PLANNED")
        s = services.trip_summary(t)
        self.assertEqual(s["actual"], D("1000.00"))
        self.assertEqual(s["pending"], D("2000.00"))
        self.assertEqual(s["overdue"], D("2000.00"))
        self.assertEqual(s["planned"], D("500.00"))
        self.assertEqual(s["expected"], D("3500.00"))
        self.assertEqual(s["remaining_budget"], D("9000.00"))
        self.assertEqual(s["remaining_after_expected"], D("6500.00"))
        # Before the trip: forecast == expected
        self.assertEqual(s["forecast"], D("3500.00"))
        self.assertEqual(s["budget_utilisation"], D("10.0"))
        self.assertEqual(s["health"]["flags"][0]["level"], "critical")
        # Structured fields let the client phrase the flag in the display currency.
        self.assertEqual(s["health"]["flags"][0]["code"], "overdue")
        self.assertEqual(s["health"]["flags"][0]["amount"], "2000.00")

    def test_reimbursements_do_not_change_expenditure(self):
        t = self.trip()
        self.add(t, "2000")
        before = services.trip_summary(t)["actual"]
        self.client.force_authenticate(self.alice)
        self.client.post(f"/api/trips/{t.id}/reimbursements/", {"payer": self.bob.id, "recipient": self.alice.id, "amount": "1000"}, format="json")
        self.assertEqual(services.trip_summary(t)["actual"], before)

    def test_forecast_during_trip_uses_daily_run_rate_excluding_prebooked(self):
        t = self.trip(start_offset=-1, days=4)  # day 2 of 4 today
        self.add(t, "6000", "PAID", category="ACCOMMODATION", on=t.start_date)
        self.add(t, "400", "PAID", on=t.start_date)
        self.add(t, "600", "PAID", on=self.today)
        self.add(t, "300", "PLANNED", on=self.today + timedelta(days=1))
        s = services.trip_summary(t)
        self.assertEqual(s["timeline"]["elapsed_days"], 2)
        self.assertEqual(s["daily_run_rate"], D("500.00"))  # (400+600)/2, accommodation excluded
        # 2 remaining days * 500 = 1000, minus 300 already planned on those days
        self.assertEqual(s["projected_additional"], D("700.00"))
        self.assertEqual(s["forecast"], D("7300.00") + D("700.00"))
        self.assertEqual(s["average_daily"], D("3500.00"))  # all paid in-trip / elapsed

    def test_completed_trip_forecast_is_paid_plus_pending(self):
        t = self.trip(start_offset=-10, days=3)
        self.add(t, "1000", "PAID", on=t.start_date)
        self.add(t, "400", "PLANNED", on=t.start_date)
        s = services.trip_summary(t)
        self.assertEqual(s["forecast"], D("1000.00"))

    def test_recommended_daily_allowance_and_goals(self):
        t = self.trip(budget="7000", days=7)
        self.add(t, "2100", "PENDING", category="ACCOMMODATION")
        SpendingGoal.objects.create(trip=t, category="FOOD", amount="1000")
        SpendingGoal.objects.create(trip=t, category="", amount="5000")
        self.add(t, "600", "PAID", category="FOOD")
        s = services.trip_summary(t)
        self.assertEqual(s["recommended_daily_allowance"], D("614.29"))  # (7000-2700)/7
        food = next(g for g in s["goals"] if g["category"] == "FOOD")
        self.assertEqual(food["current"], D("600.00"))
        self.assertEqual(food["utilisation"], D("60.0"))
        self.assertTrue(food["on_track"])
        whole = next(g for g in s["goals"] if g["category"] == "")
        self.assertEqual(whole["expected"], D("2700.00"))

    def test_member_contributions_distinguish_fronting_from_spending(self):
        t = self.trip()
        self.add(t, "3000", payer=self.alice)  # Alice fronts the group dinner
        self.add(t, "200", payer=self.bob, people=[self.bob])  # Bob's personal snack
        self.client.force_authenticate(self.bob)
        res = self.client.get(f"/api/trips/{t.id}/analytics/")
        self.assertEqual(res.status_code, 200)
        members = {m["user"]["id"]: m for m in res.data["members"]}
        self.assertEqual(D(members[self.alice.id]["paid_for_group"]), D("3000.00"))
        self.assertEqual(D(members[self.alice.id]["personal_share"]), D("1500.00"))
        self.assertEqual(D(members[self.alice.id]["paid_on_behalf_of_others"]), D("1500.00"))
        self.assertEqual(D(members[self.bob.id]["personal_share"]), D("1700.00"))
        # Sorted by personal share: Bob consumed more despite paying less
        self.assertEqual(res.data["members"][0]["user"]["id"], self.bob.id)
        titles = [i["title"] for i in res.data["insights"]]
        self.assertTrue(any("fronted" in x for x in titles))
        self.assertFalse(any("biggest spender" in x.lower() for x in titles))
        self.assertEqual(D(res.data["me"]["owe"]), D("1500.00"))
        self.assertEqual(len(res.data["daily"]), 8)  # before-trip bucket + 7 days

    def test_overview(self):
        t = self.trip()
        self.add(t, "2000", "PAID")
        self.add(t, "900", "PENDING", category="ACCOMMODATION", payment_deadline=(self.today + timedelta(days=3)).isoformat())
        self.client.force_authenticate(self.bob)
        res = self.client.get("/api/overview/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["counts"]["upcoming"], 1)
        self.assertEqual(D(res.data["trips"][0]["finance"]["actual"]), D("2000.00"))
        self.assertEqual(D(res.data["trips"][0]["finance"]["my_owe"]), D("1000.00"))
        self.assertEqual(res.data["personal"]["currency"], "SGD")
        self.assertGreater(D(res.data["personal"]["owe"]), 0)
        self.assertEqual(len(res.data["deadlines"]), 1)
        self.assertEqual(res.data["deadlines"][0]["days_left"], 3)
        self.assertTrue(res.data["activity"])
        self.assertEqual(res.data["next_trip"]["trip"]["id"], t.id)
        self.assertIsNone(res.data["next_up"])

    def test_overview_next_up_lists_unvisited_stops_of_the_next_trip_only(self):
        from apps.itinerary.models import ItineraryDay, ItineraryStop

        t = self.trip()
        # Someone else's trip starts sooner; it must never leak into Bob's dashboard.
        other = make_trip(make_user("carol@example.com", "Carol"), name="Not mine", start=self.today + timedelta(days=2))
        day, _ = ItineraryDay.objects.get_or_create(trip=t, date=t.start_date)
        ItineraryStop.objects.create(day=day, position=0, title="Breakfast", visited=True)
        ItineraryStop.objects.create(day=day, position=1, title="Museum", start_time="10:00")
        ItineraryStop.objects.create(day=day, position=2, title="Night market")
        other_day, _ = ItineraryDay.objects.get_or_create(trip=other, date=other.start_date)
        ItineraryStop.objects.create(day=other_day, position=0, title="Secret stop")
        self.client.force_authenticate(self.bob)
        nxt = self.client.get("/api/overview/").data["next_up"]
        self.assertEqual([s["title"] for s in nxt["stops"]], ["Museum", "Night market"])
        self.assertEqual(nxt["stops"][0]["start_time"], "10:00")
        self.assertEqual(nxt["remaining"], 2)

    def test_overview_itinerary_summary_when_only_earlier_days_are_planned(self):
        from apps.itinerary.models import ItineraryDay, ItineraryStop

        t = self.trip()
        start = t.start_date
        # Plans only on the first day, and that day is already over: nothing "next up", but plans exist.
        first, _ = ItineraryDay.objects.get_or_create(trip=t, date=start)
        ItineraryStop.objects.create(day=first, position=0, title="Done already", visited=True)
        ItineraryStop.objects.create(day=first, position=1, title="Also done", visited=True)
        self.client.force_authenticate(self.bob)
        data = self.client.get("/api/overview/").data
        self.assertIsNone(data["next_up"])
        summary = data["itinerary_summary"]
        self.assertEqual(summary["planned"], 2)
        expected = max(self.today, start) if max(self.today, start) != start else start + timedelta(days=1)
        self.assertEqual(summary["open_day"]["date"], expected)
        self.assertEqual(summary["open_day"]["index"], (expected - start).days + 1)

    def test_analytics_access_control(self):
        t = self.trip()
        self.client.force_authenticate(make_user("out@example.com"))
        self.assertEqual(self.client.get(f"/api/trips/{t.id}/analytics/").status_code, 404)
        self.assertEqual(self.client.get("/api/overview/").data["counts"]["total"], 0)
