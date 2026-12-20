from datetime import date

from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user


class DaySpendingTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob, base="TWD", start=date(2026, 12, 17), days=3)
        self.client.force_authenticate(self.alice)
        self.base = f"/api/trips/{self.trip.id}"
        days = self.client.get(f"{self.base}/itinerary/").data["days"]
        self.day = days[0]

    def add_stop(self, **kw):
        payload = {"day": self.day["id"], "title": "Museum", "kind": "ACTIVITY", "start_time": "10:00", "duration_minutes": 60}
        payload.update(kw)
        return self.client.post(f"{self.base}/itinerary/stops/", payload, format="json")

    def day_spending(self):
        days = self.client.get(f"{self.base}/itinerary/").data["days"]
        return next(d for d in days if d["id"] == self.day["id"])["spending"]

    def test_estimates_against_recorded(self):
        self.assertEqual(self.add_stop(estimated_cost="350").status_code, 201)
        self.assertEqual(self.add_stop(title="Dumplings", kind="MEAL", start_time="12:00", estimated_cost="400", estimated_cost_currency="TWD").status_code, 201)
        self.add_stop(title="Night market", start_time="18:00")  # no estimate: listed, never guessed
        res = self.client.post(f"{self.base}/expenses/", {
            "description": "Lunch", "category": "FOOD", "status": "PAID", "amount": "900", "currency": "TWD", "expense_date": "2026-12-17",
            "payer": self.alice.id, "split_method": "EQUAL", "splits": [{"user": self.alice.id}, {"user": self.bob.id}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)

        s = self.day_spending()
        self.assertEqual(s["currency"], "TWD")
        self.assertEqual(s["estimated"]["per_person"], "750.00")
        self.assertEqual(s["estimated"]["group"], "1500.00")
        self.assertEqual(s["estimated"]["with_estimate"], 2)
        self.assertEqual(s["estimated"]["without"], ["Night market"])
        self.assertEqual({c["category"] for c in s["estimated"]["categories"]}, {"FOOD", "ATTRACTIONS"})
        self.assertEqual(s["recorded"]["group"], "900.00")
        self.assertEqual(s["recorded"]["count"], 1)

    def test_estimate_defaults_to_trip_currency_and_can_be_cleared(self):
        stop = self.add_stop(estimated_cost="12.50").data
        self.assertEqual(stop["estimated_cost_currency"], "TWD")
        res = self.client.patch(f"{self.base}/itinerary/stops/{stop['id']}/", {"estimated_cost": None}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIsNone(res.data["estimated_cost"])
        self.assertEqual(res.data["estimated_cost_currency"], "")

    def test_rejects_negative_or_unknown_currency(self):
        self.assertEqual(self.add_stop(estimated_cost="-5").status_code, 400)
        self.assertEqual(self.add_stop(estimated_cost="5", estimated_cost_currency="XXX").status_code, 400)

    def test_foreign_estimate_is_converted_and_flagged(self):
        self.add_stop(estimated_cost="10", estimated_cost_currency="SGD")
        s = self.day_spending()
        self.assertTrue(s["estimated"]["converted_at_todays_rate"])
        self.assertGreater(float(s["estimated"]["per_person"]), 10)
