"""Board-driven day planning checked against (mocked) map data: hours, travel legs, feasibility, repair."""

import json
from datetime import date
from unittest import mock

from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from apps.ai.models import AIDayPlan
from apps.core.testing import make_trip, make_user
from apps.itinerary.models import ItineraryDay, ItineraryStop
from apps.itinerary.services import ensure_days
from apps.locations import hours
from apps.locations.models import PlaceVote, SavedLocation

from .test_gemini import GEMINI, reply


class OpeningHoursTests(SimpleTestCase):
    MON = date(2026, 12, 21)
    SUN = date(2026, 12, 27)

    def test_common_forms(self):
        spec = "Mo-Fr 09:00-17:00; Sa 10:00-14:00; Su off"
        self.assertEqual(hours.windows_on(spec, self.MON), [(540, 1020)])
        self.assertEqual(hours.windows_on(spec, self.SUN), [])
        self.assertEqual(hours.windows_on("24/7", self.SUN), [(0, 1440)])
        self.assertEqual(hours.windows_on("Tu-Su 09:00-12:00,13:00-18:00", self.SUN), [(540, 720), (780, 1080)])
        self.assertEqual(hours.windows_on("11:00-21:00", self.MON), [(660, 1260)])

    def test_past_midnight_carries_into_the_next_morning(self):
        # A night market open 17:00-01:00 every day: Monday 00:30 is still Sunday night's opening.
        self.assertEqual(hours.windows_on("Mo-Su 17:00-01:00", self.MON), [(0, 60), (1020, 1500)])

    def test_unknown_forms_are_not_guessed(self):
        for spec in ["", "Jan-Mar Mo-Fr 09:00-17:00", "Mo-Fr 10:00+", "PH off; Mo-Fr 09:00-17:00", "sunrise-sunset", '"by appointment"']:
            self.assertIsNone(hours.windows_on(spec, self.MON), spec)
            self.assertEqual(hours.check_visit(spec, self.MON, 600, 660)["status"], "unverified")

    def test_check_visit(self):
        spec = "Mo-Sa 10:00-18:00; Su off"
        self.assertEqual(hours.check_visit(spec, self.MON, 600, 690)["status"], "open")
        late = hours.check_visit(spec, self.MON, 1020, 1110)
        self.assertEqual(late["status"], "conflict")
        self.assertIn("Closes at 6:00 PM", late["message"])
        self.assertIn("Opens at 10:00 AM", hours.check_visit(spec, self.MON, 540, 660)["message"])
        self.assertEqual(hours.check_visit(spec, self.SUN, 600, 660)["status"], "closed")


def fake_route(points, mode, user=None):
    (a, b) = points
    km = abs(float(a[0]) - float(b[0])) * 111
    minutes = km * (15 if mode == "walk" else 4) + (8 if mode == "transit" else 0)
    steps = [{"kind": "walk", "text": "", "duration_s": 240, "distance_m": 300}, {"kind": "ride", "text": "Take the Red Line toward Tamsui (5 stops)", "duration_s": 600, "distance_m": 5000}] if mode == "transit" else []
    return {"mode": mode, "distance_m": round(km * 1000), "duration_s": round(minutes * 60), "legs": [], "steps": steps, "approximate": mode == "transit", "geometry": {}, "provider": "geoapify"}


DETAILS = {"m-1": {"opening_hours": "Mo-Su 09:00-17:00", "website": "https://museum.example.org", "timezone": "Asia/Taipei"}, "n-1": {"opening_hours": "Mo-Su 17:00-23:30", "website": "", "timezone": ""}}


@override_settings(**GEMINI)
@mock.patch("apps.locations.geoapify.configured", lambda: True)
@mock.patch("apps.locations.geoapify.route", side_effect=fake_route)
@mock.patch("apps.locations.geoapify.place_details", side_effect=lambda ext, user=None: DETAILS.get(ext, {"opening_hours": "", "website": "", "timezone": ""}))
class BoardPlanningTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        ensure_days(self.trip)
        self.day = ItineraryDay.objects.filter(trip=self.trip).order_by("date").first()
        self.museum = SavedLocation.objects.create(trip=self.trip, name="Palace Museum", latitude="25.1024", longitude="121.5485", provider="geoapify", external_place_id="m-1")
        self.market = SavedLocation.objects.create(trip=self.trip, name="Shilin Night Market", latitude="25.0880", longitude="121.5240", provider="geoapify", external_place_id="n-1", category="NIGHT_MARKET")
        self.zoo = SavedLocation.objects.create(trip=self.trip, name="Far Zoo", latitude="24.9984", longitude="121.5810", provider="geoapify", external_place_id="z-1")
        PlaceVote.objects.create(location=self.museum, user=self.bob)
        self.url = f"/api/trips/{self.trip.id}/ai/plans/"
        self.client.force_authenticate(self.alice)

    def draft(self, market_time="14:00", gap_start="10:40", include_zoo=False):
        items = [
            {"start_time": "09:30", "duration_minutes": 60, "title": "Palace Museum", "kind": "ACTIVITY", "place_id": self.museum.id, "reason": "Morning visit"},
            {"start_time": gap_start, "duration_minutes": 60, "title": "Shilin Night Market", "kind": "MEAL", "place_id": self.market.id, "reason": "Snacks"} if market_time is None else
            {"start_time": market_time, "duration_minutes": 90, "title": "Shilin Night Market", "kind": "MEAL", "place_id": self.market.id, "reason": "Snacks"},
        ]
        if include_zoo:
            items.append({"start_time": "11:30", "duration_minutes": 90, "title": "Far Zoo", "kind": "ACTIVITY", "place_id": self.zoo.id, "reason": "Animals"})
        out = {"title": "Museum and market", "summary": "s", "rationale": "r", "items": items}
        if not include_zoo:
            out["not_included"] = [{"place_id": self.zoo.id, "reason": "It is across town from the museum and there isn't time today."}]
        return out

    def post(self, replies, **body):
        with mock.patch("apps.ai.gemini._post", side_effect=[reply(r) for r in replies]) as post:
            res = self.client.post(self.url, {"day": self.day.id, "place_ids": [self.museum.id, self.market.id, self.zoo.id], "mode": "only", "start_time": "09:00", "end_time": "22:00", **body}, format="json")
        return res, post

    def test_selected_places_reach_the_prompt_with_verified_hours_only(self, *_):
        fixed = self.draft(market_time="18:00")
        res, post = self.post([fixed])
        self.assertEqual(res.status_code, 201, res.content)
        prompt = post.call_args_list[0][0][1]["contents"][0]["parts"][0]["text"]
        data = json.loads(prompt.split("Trip data (JSON):\n", 1)[1])
        chosen = {p["name"]: p for p in data["selected_places"]}
        self.assertEqual(chosen["Palace Museum"]["opening_hours_this_day_verified"], "09:00-17:00")
        self.assertEqual(chosen["Palace Museum"]["members_keen"], 1)
        self.assertEqual(chosen["Far Zoo"]["opening_hours"], "unknown: do not assume")  # no hours: never invented
        self.assertIn("ONLY the selected places", prompt)
        self.assertTrue(data["straight_line_distances_between_selected"])
        self.museum.refresh_from_db()
        self.assertEqual((self.museum.opening_hours, self.museum.website), ("Mo-Su 09:00-17:00", "https://museum.example.org"))
        self.assertIsNotNone(self.museum.details_checked_at)

    def test_left_out_place_is_explained_with_a_suggestion(self, *_):
        res, _ = self.post([self.draft(market_time="18:00")])
        a = res.data["analysis"]
        self.assertEqual([(n["name"], n["reason"]) for n in a["not_included"]], [("Far Zoo", "It is across town from the museum and there isn't time today.")])
        self.assertFalse(a["feasibility"]["fits"])
        self.assertTrue(any(r["code"] == "not_included" for r in a["feasibility"]["reasons"]))
        self.assertIn(f"drop:{self.zoo.id}", [s["action"] for s in a["feasibility"]["suggestions"]])

    def test_travel_legs_and_hours_are_attached(self, *_):
        res, _ = self.post([self.draft(market_time="18:00")])
        items = {i["title"]: i for i in res.data["items"]}
        leg = items["Shilin Night Market"]["leg"]
        self.assertEqual(leg["status"], "ok")
        self.assertEqual(leg["from"], "Palace Museum")
        self.assertEqual({o["mode"] for o in leg["options"]}, {"walk", "transit"})
        transit = next(o for o in leg["options"] if o["mode"] == "transit")
        self.assertTrue(transit["approximate"])
        self.assertEqual(transit["steps"][1]["text"], "Take the Red Line toward Tamsui (5 stops)")
        self.assertIn("google.com/maps/dir/", leg["directions_url"])
        self.assertEqual(items["Palace Museum"]["hours"]["status"], "open")
        self.assertEqual(items["Palace Museum"]["hours"]["source"], "OpenStreetMap via Geoapify")

    def test_closed_and_too_tight_drafts_get_one_repair_pass(self, *_):
        broken = self.draft(market_time=None, gap_start="10:35")  # night market at 10:35 (closed), 5 min after the museum
        fixed = self.draft(market_time="18:00")
        res, post = self.post([broken, fixed])
        self.assertEqual(post.call_count, 2)  # the draft, then one repair with the verified facts
        repair_prompt = post.call_args_list[1][0][1]["contents"][0]["parts"][0]["text"]
        self.assertIn("Not open at 10:35 AM. Hours that day: 5:00 PM–11:30 PM", repair_prompt)
        self.assertIn("Only 5 min to get here", repair_prompt)
        self.assertIn("by public transport", repair_prompt)
        market = next(i for i in res.data["items"] if i["title"] == "Shilin Night Market")
        self.assertEqual(market["start_time"], "18:00")
        self.assertEqual(market["hours"]["status"], "open")
        self.assertTrue(res.data["analysis"]["repaired"])

    def test_a_failed_repair_keeps_the_explained_draft(self, *_):
        broken = self.draft(market_time=None, gap_start="10:35")
        res, post = self.post([broken, {"nonsense": True}, {"nonsense": True}])
        self.assertEqual(res.status_code, 201, res.content)
        reasons = " ".join(r["text"] for r in res.data["analysis"]["feasibility"]["reasons"])
        self.assertIn("Not open at 10:35 AM", reasons)
        self.assertFalse(res.data["analysis"]["feasibility"]["fits"])

    def test_apply_carries_verified_travel_and_hours_into_the_itinerary(self, *_):
        res, _ = self.post([self.draft(market_time="18:00")])
        out = self.client.post(f"{self.url}{res.data['id']}/apply/", {}, format="json")
        self.assertEqual(out.status_code, 200, out.content)
        market = ItineraryStop.objects.get(day=self.day, title="Shilin Night Market")
        self.assertEqual(market.travel_mode, "Public transport")
        self.assertGreater(market.travel_minutes, 0)
        self.assertIn("Take the Red Line toward Tamsui", market.notes)
        self.assertIn("Open 5:00 PM–11:30 PM that day", market.notes)

    def test_no_request_text_needed_when_places_are_picked_but_needed_otherwise(self, *_):
        res, _ = self.post([self.draft(market_time="18:00")], request="")
        self.assertEqual(res.status_code, 201)
        with mock.patch("apps.ai.gemini._post") as post:
            res = self.client.post(self.url, {"day": self.day.id, "request": ""}, format="json")
        self.assertEqual(res.status_code, 400)
        post.assert_not_called()

    def test_places_from_another_trip_are_refused(self, *_):
        other = make_trip(self.bob, self.alice)
        stranger = SavedLocation.objects.create(trip=other, name="Elsewhere")
        with mock.patch("apps.ai.gemini._post") as post:
            res = self.client.post(self.url, {"day": self.day.id, "place_ids": [stranger.id]}, format="json")
        self.assertEqual(res.status_code, 400)
        post.assert_not_called()
        self.assertFalse(AIDayPlan.objects.exists())

    def test_travel_is_measured_past_stops_without_a_location(self, *_):
        draft = self.draft(market_time="18:00")
        draft["items"].insert(1, {"start_time": "12:00", "duration_minutes": 60, "title": "Lunch nearby", "kind": "MEAL", "reason": "Lunch"})
        res, _ = self.post([draft])
        items = {i["title"]: i for i in res.data["items"]}
        self.assertIsNone(items["Lunch nearby"]["leg"])  # no place: no travel row of its own
        leg = items["Shilin Night Market"]["leg"]
        self.assertEqual((leg["from"], leg["status"]), ("Palace Museum", "ok"))
        self.assertEqual(leg["gap_minutes"], 18 * 60 - (10 * 60 + 30) - 60)  # the lunch hour isn't travel time

    def test_the_place_behind_tight_connections_can_be_left_out(self, *_):
        draft = self.draft(market_time="18:00", include_zoo=True)
        draft["items"][2]["start_time"] = "10:40"  # 10 min after the museum, far across town
        draft["items"][1]["start_time"] = "12:20"  # market right after the zoo: closed and too tight
        res, post = self.post([draft, draft])
        self.assertEqual(post.call_count, 2)  # repair attempted
        actions = [sg["action"] for sg in res.data["analysis"]["feasibility"]["suggestions"]]
        self.assertIn(f"drop:{self.zoo.id}", actions)
