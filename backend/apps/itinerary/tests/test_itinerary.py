from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.itinerary import engine
from apps.itinerary.engine import StopIn
from apps.locations.models import SavedLocation
from apps.notifications.models import Notification


def S(id, start=None, dur=60, travel=None, locked=False, lat=None, lng=None, loc=None):
    return StopIn(id=id, title=f"Stop {id}", start=start, duration=dur, travel=travel, locked=locked, lat=lat, lng=lng, location_id=loc)


class EngineTests(SimpleTestCase):
    def codes(self, result):
        return [i["code"] for i in result["issues"]]

    def test_overlap_and_impossible(self):
        r = engine.analyse_day([S(1, 9 * 60, 120), S(2, 10 * 60 + 30, travel=10)])
        self.assertIn("overlap", self.codes(r))
        r = engine.analyse_day([S(1, 9 * 60, 60), S(2, 10 * 60 + 10, travel=30)])
        self.assertIn("impossible", self.codes(r))
        r = engine.analyse_day([S(1, 9 * 60, 60), S(2, 10 * 60 + 30, travel=30)])
        self.assertNotIn("impossible", self.codes(r))

    def test_travel_unknown_reported_not_invented(self):
        r = engine.analyse_day([S(1, 9 * 60), S(2, 10 * 60)])
        self.assertIn("travel_unknown", self.codes(r))
        self.assertNotIn("impossible", self.codes(r))

    def test_free_time_and_past_midnight(self):
        r = engine.analyse_day([S(1, 9 * 60, 60, loc=1), S(2, 13 * 60, travel=30, loc=2)])
        self.assertEqual(r["free_time"][0]["minutes"], 13 * 60 - (10 * 60 + 30))
        r = engine.analyse_day([S(1, 23 * 60, 120)])
        self.assertIn("past_midnight", self.codes(r))

    def test_packed_and_clusters(self):
        stops = [S(i, None, 120, travel=15) for i in range(1, 7)]
        self.assertTrue(engine.analyse_day(stops)["packed"])
        # Stops 1 and 3 are ~150 m apart; stop 2 is far away in between.
        r = engine.analyse_day([S(1, lat=25.0330, lng=121.5654), S(2, lat=25.1, lng=121.6, travel=20), S(3, lat=25.0340, lng=121.5660, travel=20)])
        self.assertIn([1, 3], [sorted(c) for c in r["clusters"]])
        self.assertIn("split_cluster", self.codes(r))
        self.assertIsNotNone(r["stops"][2]["straight_line_km"])

    def test_auto_schedule_respects_locks_and_travel(self):
        times, issues = engine.auto_schedule([S(1, dur=90), S(2, dur=60, travel=30), S(3, start=12 * 60 + 15, dur=60, locked=True, travel=15)], 9 * 60)
        self.assertEqual(times, {1: 540, 2: 660, 3: 735})
        self.assertEqual(issues, [])
        times, issues = engine.auto_schedule([S(1, dur=240), S(2, start=10 * 60, locked=True, travel=0)], 9 * 60)
        self.assertEqual(times[2], 600)
        self.assertEqual(issues[0].code, "locked_conflict")
        times, _ = engine.auto_schedule([S(1, start=8 * 60 + 30, dur=45), S(2, travel=15)], 9 * 60)
        self.assertEqual(times, {1: 510, 2: 570})


class ItineraryApiTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob, days=3)
        self.client.force_authenticate(self.alice)
        self.url = f"/api/trips/{self.trip.id}/itinerary/"

    def get(self):
        res = self.client.get(self.url)
        self.assertEqual(res.status_code, 200)
        return res.data

    def add(self, day, **body):
        res = self.client.post(f"{self.url}stops/", {"day": day, **body}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_days_created_for_trip_dates(self):
        data = self.get()
        self.assertEqual(len(data["days"]), 3)
        self.assertEqual(data["days"][0]["date"], self.trip.start_date.isoformat())

    def test_add_reorder_move_and_lock(self):
        days = self.get()["days"]
        d1, d2 = days[0]["id"], days[1]["id"]
        a = self.add(d1, title="Palace Museum", duration_minutes=180)
        b = self.add(d1, title="Shilin Night Market", start_time="18:00")
        self.assertEqual([a["position"], b["position"]], [1, 2])
        res = self.client.post(f"{self.url}days/{d1}/reorder/", {"order": [b["id"], a["id"]]}, format="json")
        self.assertEqual([s["title"] for s in res.data["days"][0]["stops"]], ["Shilin Night Market", "Palace Museum"])
        self.assertEqual(self.client.post(f"{self.url}days/{d1}/reorder/", {"order": [a["id"]]}, format="json").data["error"]["code"], "order_mismatch")

        self.client.patch(f"{self.url}stops/{b['id']}/", {"is_locked": True}, format="json")
        res = self.client.post(f"{self.url}stops/{b['id']}/move/", {"day": d2}, format="json")
        self.assertEqual(res.data["error"]["code"], "locked")
        res = self.client.post(f"{self.url}days/{d1}/reorder/", {"order": [a["id"], b["id"]]}, format="json")
        self.assertEqual(res.data["error"]["code"], "locked")

        res = self.client.post(f"{self.url}stops/{a['id']}/move/", {"day": d2, "position": 1}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["days"][1]["stops"][0]["title"], "Palace Museum")
        self.assertEqual(res.data["days"][0]["stops"][0]["position"], 1)

    def test_auto_schedule_and_analysis(self):
        d1 = self.get()["days"][0]["id"]
        self.client.patch(f"{self.url}days/{d1}/", {"day_start": "08:30"}, format="json")
        self.add(d1, title="Breakfast", kind="MEAL", duration_minutes=45)
        self.add(d1, title="Museum", duration_minutes=120, travel_minutes=20)
        res = self.client.post(f"{self.url}days/{d1}/auto-schedule/")
        stops = res.data["days"][0]["stops"]
        self.assertEqual([s["start_time"] for s in stops], ["08:30:00", "09:35:00"])
        self.assertEqual(res.data["schedule_issues"], [])
        self.assertEqual(res.data["days"][0]["analysis"]["issues"], [])

    def test_location_stop_and_cross_trip_guard(self):
        loc = SavedLocation.objects.create(trip=self.trip, name="Taipei 101", latitude="25.033964", longitude="121.564468", estimated_duration_minutes=90)
        other = make_trip(self.bob, name="Other")
        foreign = SavedLocation.objects.create(trip=other, name="Elsewhere")
        d1 = self.get()["days"][0]["id"]
        s = self.add(d1, location=loc.id)
        self.assertEqual(s["title"], "Taipei 101")
        self.assertEqual(s["duration_minutes"], 90)
        res = self.client.post(f"{self.url}stops/", {"day": d1, "location": foreign.id}, format="json")
        self.assertEqual(res.status_code, 400)
        other_day = self.client.get(f"/api/trips/{other.id}/itinerary/")
        self.assertEqual(other_day.status_code, 404)

    def test_visited_delete_and_notifications(self):
        d1 = self.get()["days"][0]["id"]
        s = self.add(d1, title="Elephant Mountain")
        self.add(d1, title="Dinner")
        self.assertEqual(Notification.objects.filter(user=self.bob, kind="ITINERARY_UPDATED").count(), 1)  # deduped per day
        self.client.force_authenticate(self.bob)
        self.assertTrue(self.client.patch(f"{self.url}stops/{s['id']}/", {"visited": True}, format="json").data["visited"])
        self.assertEqual(self.client.delete(f"{self.url}stops/{s['id']}/").status_code, 204)
        data = self.get()
        self.assertEqual(data["days"][0]["stops"][0]["position"], 1)
        self.assertEqual(data["totals"]["stops"], 1)

    def test_validation(self):
        d1 = self.get()["days"][0]["id"]
        self.assertEqual(self.client.post(f"{self.url}stops/", {"day": d1, "title": ""}, format="json").status_code, 400)
        self.assertEqual(self.client.post(f"{self.url}stops/", {"day": d1, "title": "X", "duration_minutes": 0}, format="json").status_code, 400)
        self.assertEqual(self.client.post(f"{self.url}stops/", {"title": "X"}, format="json").status_code, 400)
