"""AI suggestions -> real places -> board and itinerary. The places provider and Gemini are mocked."""

from unittest.mock import patch

from rest_framework.test import APITestCase

from apps.ai.models import AIDayPlan
from apps.ai.services import grounding
from apps.core.testing import make_trip, make_user
from apps.itinerary.models import ItineraryDay, ItineraryStop
from apps.itinerary.services import ensure_days
from apps.locations.models import SavedLocation
from apps.locations.providers import PlaceResult

CENTRE = (25.04, 121.51)
KNOWN = {
    "longshan temple": PlaceResult("geo-1", "Longshan Temple", "211 Guangzhou St, Wanhua, Taipei", 25.0372, 121.4999, "ATTRACTION", "geoapify"),
    "maokong gondola": PlaceResult("geo-2", "Maokong Gondola", "Xinguang Rd, Wenshan, Taipei", 24.9681, 121.5880, "ATTRACTION", "geoapify"),
    "far away temple": PlaceResult("geo-3", "Far Away Temple", "Kaohsiung", 22.62, 120.30, "ATTRACTION", "geoapify"),
    "shilin": PlaceResult("geo-4", "Shilin District", "Shilin, Taipei", 25.09, 121.52, "OTHER", "geoapify", precise=False),
}


class FakeProvider:
    enabled = True
    calls = 0

    def search(self, query, *, near=None, limit=8, user=None):
        FakeProvider.calls += 1
        name = query.split(",")[0].strip().lower()
        return [KNOWN[name]] if name in KNOWN else [PlaceResult("geo-x", "Somewhere Else Entirely", "", 25.0, 121.5, "OTHER", "geoapify")]


@patch("apps.ai.services.grounding.get_places_provider", lambda: FakeProvider())
@patch("apps.ai.services.grounding.trip_centre", lambda trip: CENTRE)
class GroundingTests(APITestCase):
    def setUp(self):
        self.alice, self.bob, self.eve = make_user("alice@example.com", "Alice"), make_user("bob@example.com", "Bob"), make_user("eve@example.com", "Eve")
        self.trip = make_trip(self.alice, self.bob)
        ensure_days(self.trip)
        self.day = ItineraryDay.objects.filter(trip=self.trip).order_by("date").first()
        self.client.force_authenticate(self.alice)
        self.url = f"/api/trips/{self.trip.id}/ai/ideas/save/"

    def test_only_precise_name_matched_nearby_places_are_linked(self):
        ideas = [{"title": t, "area": ""} for t in ("Longshan Temple", "Far Away Temple", "Shilin", "Sunset walk by the river")]
        out = grounding.ground_ideas(self.trip, ideas)
        self.assertEqual(out[0]["place"]["external_id"], "geo-1")
        self.assertEqual(out[0]["place"]["latitude"], 25.0372)
        self.assertIsNone(out[1]["place"])  # 170 km away: not this trip's place
        self.assertIsNone(out[2]["place"])  # an area centre, not a spot
        self.assertIsNone(out[3]["place"])  # provider's result has a different name

    def test_recommend_returns_grounded_ideas(self):
        fake = {"intro": "x", "items": [{"title": "Longshan Temple", "category": "ATTRACTION", "area": "Wanhua", "why": "Old temple"}]}
        with patch("apps.ai.services.recommendations.suggest", return_value=fake):
            r = self.client.post(f"/api/trips/{self.trip.id}/ai/recommend/", {"kind": "activities"}, format="json")
        item = r.data["result"]["items"][0]
        self.assertEqual(item["place"]["address"], "211 Guangzhou St, Wanhua, Taipei")
        self.assertIsNone(item["saved_place_id"])

    def test_save_to_board_carries_verified_place_and_is_idempotent(self):
        idea = {"title": "Longshan Temple", "area": "Wanhua", "category": "ATTRACTION", "why": "Lovely at dusk", "duration_minutes": 60, "check": "Closing time"}
        r = self.client.post(self.url, idea, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.data["created"] and r.data["pinned"])
        loc = SavedLocation.objects.get(pk=r.data["place"]["id"])
        self.assertEqual((loc.external_place_id, loc.provider, loc.data_source, loc.coordinate_source), ("geo-1", "geoapify", "EXTERNAL", "SEARCH"))
        self.assertEqual(float(loc.latitude), 25.0372)
        self.assertEqual(loc.description, "Lovely at dusk")
        self.assertIn("Suggested by TripWise AI", loc.notes)
        again = self.client.post(self.url, idea, format="json")  # double click
        self.assertEqual(again.status_code, 200)
        self.assertFalse(again.data["created"])
        self.assertEqual(SavedLocation.objects.filter(trip=self.trip, name="Longshan Temple").count(), 1)

    def test_add_to_day_creates_pinned_stop_once_and_keeps_existing_stops(self):
        mine = ItineraryStop.objects.create(day=self.day, position=1, title="Hotel breakfast", created_by=self.alice)
        body = {"title": "Maokong Gondola", "category": "ATTRACTION", "day": self.day.id, "start_time": "15:00"}
        r = self.client.post(self.url, body, format="json")
        self.assertEqual(r.status_code, 201)
        stop = ItineraryStop.objects.get(pk=r.data["stop"]["id"])
        self.assertEqual((stop.day_id, stop.start_time.strftime("%H:%M"), stop.location.external_place_id), (self.day.id, "15:00", "geo-2"))
        r2 = self.client.post(self.url, body, format="json")
        self.assertFalse(r2.data["stop_created"])
        self.assertEqual(self.day.stops.count(), 2)
        self.assertTrue(ItineraryStop.objects.filter(pk=mine.pk, title="Hotel breakfast").exists())

    def test_unfound_suggestion_is_saved_unpinned_without_invented_coordinates(self):
        r = self.client.post(self.url, {"title": "Sunset walk by the river", "area": "Dadaocheng"}, format="json")
        self.assertTrue(r.data["created"])
        self.assertFalse(r.data["pinned"])
        loc = SavedLocation.objects.get(pk=r.data["place"]["id"])
        self.assertIsNone(loc.latitude)
        self.assertEqual(loc.data_source, "USER")

    def test_day_from_another_trip_and_non_members_are_refused(self):
        other = make_trip(self.eve)
        ensure_days(other)
        foreign = ItineraryDay.objects.filter(trip=other).first()
        self.assertEqual(self.client.post(self.url, {"title": "Longshan Temple", "day": foreign.id}, format="json").status_code, 404)
        self.client.force_authenticate(self.eve)
        self.assertIn(self.client.post(self.url, {"title": "Longshan Temple"}, format="json").status_code, (403, 404))
        self.assertFalse(SavedLocation.objects.filter(trip=self.trip).exists())

    def test_applying_a_plan_pins_new_named_places_and_reports_the_rest(self):
        items = [
            {"ref": "a1", "source": "ai", "start_time": "09:00", "duration_minutes": 60, "title": "Temple visit", "kind": "ACTIVITY", "place_name": "Longshan Temple", "place_id": None, "accepted": True},
            {"ref": "a2", "source": "ai", "start_time": "12:00", "duration_minutes": 60, "title": "Lunch nearby", "kind": "MEAL", "place_name": "", "place_id": None, "accepted": True},
            {"ref": "a3", "source": "ai", "start_time": "14:00", "duration_minutes": 90, "title": "Riverside stroll", "kind": "ACTIVITY", "place_name": "Hidden riverside path", "place_id": None, "accepted": True},
        ]
        plan = AIDayPlan.objects.create(trip=self.trip, day=self.day, user=self.alice, request="x", items=items)
        r = self.client.post(f"/api/trips/{self.trip.id}/ai/plans/{plan.id}/apply/", {}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data["unpinned"], ["Riverside stroll"])
        temple = self.day.stops.get(title="Temple visit")
        self.assertEqual(temple.location.external_place_id, "geo-1")
        self.assertIsNone(self.day.stops.get(title="Lunch nearby").location)
        # Applying twice is refused, so nothing is duplicated.
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/ai/plans/{plan.id}/apply/", {}, format="json").status_code, 400)
        self.assertEqual(self.day.stops.count(), 3)
