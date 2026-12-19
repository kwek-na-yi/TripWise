"""Gemini integration tests. The network call (``apps.ai.gemini._post``) is always mocked."""

import io
import json
import urllib.error
from datetime import time, timedelta
from unittest import mock

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.ai.models import AIDayPlan, AIResponseCache, AIUsage
from apps.core.testing import make_trip, make_user
from apps.itinerary.models import ItineraryDay, ItineraryStop
from apps.itinerary.services import ensure_days
from apps.locations.models import SavedLocation

GEMINI = {"AI_PROVIDER": "gemini", "GEMINI_API_KEY": "test-key-not-real", "AI_USER_DAILY_LIMIT": 5, "AI_GLOBAL_PER_MINUTE": 50, "AI_GLOBAL_DAILY_LIMIT": 100}


def reply(payload: dict) -> dict:
    return {"candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}, "finishReason": "STOP"}], "usageMetadata": {"promptTokenCount": 120, "candidatesTokenCount": 80}}


def plan_payload(place_id=None, stop_id=None):
    items = [
        {"start_time": "10:00", "duration_minutes": 90, "title": "Taipei 101", "kind": "ACTIVITY", "place_name": "Taipei 101", "place_id": place_id, "reason": "Start with the view", "warnings": ["Check opening hours"]},
        {"start_time": "12:00", "duration_minutes": 60, "title": "Beef noodle lunch", "kind": "MEAL", "reason": "Nearby lunch"},
        {"start_time": "25:99", "duration_minutes": 60, "title": "Broken time", "kind": "ACTIVITY", "reason": "x"},
        {"start_time": "13:30", "duration_minutes": 0, "title": "Zero duration", "kind": "ACTIVITY", "reason": "x"},
        {"start_time": "14:00", "duration_minutes": 120, "title": "Ximending", "kind": "WRONG", "place_id": 999999, "reason": "Shopping"},
    ]
    if stop_id:
        items.append({"start_time": "06:00", "duration_minutes": 15, "title": "Changed by AI", "kind": "ACTIVITY", "existing_stop_id": stop_id, "reason": "moved"})
    return {"title": "Your Taipei day", "summary": "A relaxed day", "rationale": "Nearby places together", "items": items}


@override_settings(**GEMINI)
class DayPlannerTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        ensure_days(self.trip)
        self.day = ItineraryDay.objects.filter(trip=self.trip).order_by("date").first()
        self.place = SavedLocation.objects.create(trip=self.trip, name="Taipei 101", latitude="25.033964", longitude="121.564468")
        self.stop = ItineraryStop.objects.create(day=self.day, title="Hotel breakfast", start_time=time(8, 0), duration_minutes=45, is_locked=True)
        self.url = f"/api/trips/{self.trip.id}/ai/plans/"
        self.client.force_authenticate(self.alice)

    def create(self, payload=None, **extra):
        with mock.patch("apps.ai.gemini._post", return_value=reply(payload or plan_payload(self.place.id, self.stop.id))) as post:
            res = self.client.post(self.url, {"day": self.day.id, "request": "Taipei 101, beef noodles, Ximending", "start_time": "09:30", "end_time": "21:00", **extra}, format="json")
        return res, post

    def test_generates_validated_plan_without_touching_itinerary(self):
        res, post = self.create()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(post.call_count, 1)
        sent = post.call_args[0][1]
        self.assertEqual(sent["generationConfig"]["responseMimeType"], "application/json")
        prompt = sent["contents"][0]["parts"][0]["text"]
        self.assertNotIn("alice@example.com", prompt)  # no personal data
        self.assertNotIn("Alice", prompt)
        items = res.data["items"]
        titles = [i["title"] for i in items]
        self.assertEqual(titles, ["Hotel breakfast", "Taipei 101", "Beef noodle lunch", "Ximending"])  # invalid items dropped, sorted
        existing = items[0]
        self.assertEqual((existing["source"], existing["start_time"], existing["existing_stop_id"]), ("existing", "08:00", self.stop.id))  # AI change ignored
        self.assertEqual(items[1]["place_id"], self.place.id)
        ximending = items[3]
        self.assertIsNone(ximending["place_id"])  # unknown place id removed
        self.assertEqual(ximending["kind"], "ACTIVITY")
        self.assertEqual(ximending["end_time"], "16:00")
        self.assertEqual(ItineraryStop.objects.filter(day=self.day).count(), 1)  # nothing written yet
        self.assertEqual(AIUsage.objects.get(status=AIUsage.Status.OK).prompt_tokens, 120)

    def test_identical_request_is_served_from_cache(self):
        self.create()
        res, post = self.create()
        self.assertEqual(res.status_code, 201)
        self.assertEqual(post.call_count, 0)
        self.assertTrue(AIUsage.objects.filter(status=AIUsage.Status.CACHED).exists())
        res, post = self.create(fresh=True)  # explicit regenerate
        self.assertEqual(post.call_count, 1)

    def test_invalid_ai_output_is_rejected(self):
        for bad in ({"candidates": [{"content": {"parts": [{"text": "not json"}]}}]}, reply({"title": "x", "summary": "", "rationale": "", "items": [{"title": "no time"}]})):
            AIResponseCache.objects.all().delete()
            with mock.patch("apps.ai.gemini._post", return_value=bad):
                res = self.client.post(self.url, {"day": self.day.id, "request": "something", "fresh": True}, format="json")
            self.assertEqual(res.status_code, 502, res.content)
            self.assertEqual(res.data["error"]["code"], "ai_invalid_response")
        self.assertEqual(AIDayPlan.objects.count(), 0)

    def test_provider_rate_limit_is_friendly_and_backs_off(self):
        err = urllib.error.HTTPError("u", 429, "Too Many Requests", {}, io.BytesIO(b"{}"))
        with mock.patch("apps.ai.gemini._post", side_effect=err):
            res = self.client.post(self.url, {"day": self.day.id, "request": "plan it"}, format="json")
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.data["error"]["code"], "ai_rate_limited")
        self.assertIn("manually", res.data["error"]["message"])
        with mock.patch("apps.ai.gemini._post") as post:  # cooldown: Google is not called again
            res = self.client.post(self.url, {"day": self.day.id, "request": "plan it again"}, format="json")
        self.assertEqual(res.status_code, 429)
        post.assert_not_called()

    def test_network_failure_and_timeout(self):
        for exc, code in ((urllib.error.URLError("down"), "ai_unavailable"), (TimeoutError(), "ai_timeout")):
            with mock.patch("apps.ai.gemini._post", side_effect=exc):
                res = self.client.post(self.url, {"day": self.day.id, "request": f"plan {code}"}, format="json")
            self.assertEqual(res.data["error"]["code"], code)

    @mock.patch("apps.ai.gemini.RETRY_DELAY_SECONDS", 0)
    def test_momentary_google_overload_is_retried_once(self):
        busy = urllib.error.HTTPError("u", 503, "Unavailable", {}, io.BytesIO(b""))
        with mock.patch("apps.ai.gemini._post", side_effect=[busy, reply(plan_payload())]) as post:
            res = self.client.post(self.url, {"day": self.day.id, "request": "retry me"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(post.call_count, 2)
        with mock.patch("apps.ai.gemini._post", side_effect=[busy, busy]) as post:
            res = self.client.post(self.url, {"day": self.day.id, "request": "still busy"}, format="json")
        self.assertEqual(res.status_code, 503)
        self.assertEqual(post.call_count, 2)  # never more than one retry
        self.assertIn("busy", res.data["error"]["message"])
        status = self.client.get(f"/api/trips/{self.trip.id}/ai/status/").data
        self.assertEqual(status["usage"]["used_today"], 1)  # the outage didn't use up the allowance

    @override_settings(AI_USER_DAILY_LIMIT=1)
    def test_per_user_daily_limit(self):
        self.create()
        res, post = self.create({**plan_payload(), "title": "other"}, request="different request")
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.data["error"]["code"], "ai_usage_limit")
        post.assert_not_called()

    def test_duplicate_click_while_in_flight_is_refused(self):
        AIUsage.objects.create(user=self.alice, trip=self.trip, feature="itinerary_plan", status=AIUsage.Status.PENDING)
        res, post = self.create()
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"]["code"], "ai_busy")
        post.assert_not_called()

    def test_edit_accept_reject_and_apply_only_accepted(self):
        plan = self.create()[0].data
        items = plan["items"]
        lunch = next(i for i in items if i["title"] == "Beef noodle lunch")
        ximending = next(i for i in items if i["title"] == "Ximending")
        lunch["start_time"] = "12:30"
        ximending["accepted"] = False
        items.append({"title": "Night market", "start_time": "19:00", "duration_minutes": 120, "kind": "MEAL"})
        res = self.client.patch(f"{self.url}{plan['id']}/", {"items": items}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        mine = next(i for i in res.data["items"] if i["title"] == "Night market")
        self.assertEqual(mine["source"], "user")
        res = self.client.post(f"{self.url}{plan['id']}/apply/", {}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        saved = {s.title: s for s in ItineraryStop.objects.filter(day=self.day)}
        self.assertEqual(set(saved), {"Hotel breakfast", "Taipei 101", "Beef noodle lunch", "Night market"})
        self.assertEqual(saved["Beef noodle lunch"].start_time, time(12, 30))
        self.assertEqual(saved["Taipei 101"].location_id, self.place.id)
        self.assertIn("Suggested by TripWise AI", saved["Taipei 101"].notes)
        self.assertEqual(saved["Hotel breakfast"].start_time, time(8, 0))  # untouched
        again = self.client.post(f"{self.url}{plan['id']}/apply/", {}, format="json")
        self.assertEqual(again.status_code, 400)  # cannot apply twice

    def test_refine_keeps_user_items_and_supports_undo(self):
        plan = self.create()[0].data
        items = plan["items"] + [{"title": "Tea with friends", "start_time": "17:00", "duration_minutes": 60, "kind": "REST"}]
        self.client.patch(f"{self.url}{plan['id']}/", {"items": items}, format="json")
        relaxed = {"title": "Relaxed", "summary": "Fewer stops", "rationale": "More breaks", "items": [{"start_time": "11:00", "duration_minutes": 120, "title": "Taipei 101", "kind": "ACTIVITY", "reason": "Later start"}]}
        with mock.patch("apps.ai.gemini._post", return_value=reply(relaxed)) as post:
            res = self.client.post(f"{self.url}{plan['id']}/refine/", {"instruction": "relax"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("more relaxed", post.call_args[0][1]["contents"][0]["parts"][0]["text"])
        titles = [i["title"] for i in res.data["items"]]
        self.assertIn("Tea with friends", titles)  # user-added item preserved
        self.assertIn("Hotel breakfast", titles)  # saved stop preserved
        self.assertNotIn("Ximending", titles)
        self.assertTrue(res.data["can_undo"])
        res = self.client.post(f"{self.url}{plan['id']}/undo/")
        self.assertIn("Ximending", [i["title"] for i in res.data["items"]])

    def test_plans_are_private_and_trip_scoped(self):
        plan = self.create()[0].data
        self.client.force_authenticate(self.bob)  # same trip, different member
        self.assertEqual(self.client.get(f"{self.url}{plan['id']}/").status_code, 404)
        self.assertEqual(self.client.post(f"{self.url}{plan['id']}/apply/", {}, format="json").status_code, 404)
        carol = make_user("carol@example.com", "Carol")
        other = make_trip(carol, name="Japan")
        ensure_days(other)
        self.client.force_authenticate(carol)
        self.assertEqual(self.client.get(f"/api/trips/{other.id}/ai/plans/{plan['id']}/").status_code, 404)
        self.assertEqual(self.client.get(f"{self.url}{plan['id']}/").status_code, 404)  # not a member
        res = self.client.post(f"/api/trips/{other.id}/ai/plans/", {"day": self.day.id, "request": "x y z"}, format="json")
        self.assertEqual(res.status_code, 404)  # another trip's day

    def test_other_trips_data_never_reaches_the_prompt(self):
        carol = make_user("carol@example.com", "Carol")
        other = make_trip(carol, name="Secret Japan")
        SavedLocation.objects.create(trip=other, name="Hidden Kyoto Shrine")
        _, post = self.create()
        prompt = post.call_args[0][1]["contents"][0]["parts"][0]["text"]
        self.assertNotIn("Hidden Kyoto Shrine", prompt)
        self.assertIn("Taipei 101", prompt)


@override_settings(**GEMINI)
class RecommendationAndAssistantTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.trip = make_trip(self.alice)
        self.client.force_authenticate(self.alice)
        self.url = f"/api/trips/{self.trip.id}/ai/recommend/"

    def test_activity_ideas(self):
        payload = {"intro": "Ideas", "ideas": [{"title": "Elephant Mountain", "category": "ATTRACTION", "why": "Sunset view", "duration_minutes": 90}, {"title": ""}]}
        with mock.patch("apps.ai.gemini._post", return_value=reply(payload)):
            res = self.client.post(self.url, {"kind": "activities", "prompt": "views"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([i["title"] for i in res.data["result"]["items"]], ["Elephant Mountain"])
        self.assertTrue(res.data["ai_generated"])

    def test_food_picks_only_reference_saved_restaurants(self):
        from apps.restaurants.models import Restaurant

        loc = SavedLocation.objects.create(trip=self.trip, name="Yong Kang Beef Noodle", category="RESTAURANT")
        r = Restaurant.objects.create(location=loc, cuisine="Taiwanese")
        payload = {"intro": "Food", "picks": [{"restaurant_id": r.id, "why": "Group favourite"}, {"restaurant_id": 424242, "why": "made up"}], "ideas": [{"dish": "Gua bao", "why": "Classic"}]}
        with mock.patch("apps.ai.gemini._post", return_value=reply(payload)):
            res = self.client.post(self.url, {"kind": "food"}, format="json")
        self.assertEqual([p["name"] for p in res.data["result"]["picks"]], ["Yong Kang Beef Noodle"])

    def test_budget_prompt_has_group_totals_but_no_individuals(self):
        with mock.patch("apps.ai.gemini._post", return_value=reply({"headline": "On track", "points": ["Fine"], "tips": []})) as post:
            res = self.client.post(self.url, {"kind": "budget"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        prompt = post.call_args[0][1]["contents"][0]["parts"][0]["text"]
        self.assertIn('"budget"', prompt)
        self.assertNotIn("Alice", prompt)
        self.assertNotIn("alice@example.com", prompt)

    @mock.patch("apps.ai.gemini.RETRY_DELAY_SECONDS", 0)
    def test_assistant_reply_and_failure(self):
        conv = self.client.post(f"/api/trips/{self.trip.id}/ai/conversations/", {}, format="json").data
        url = f"/api/trips/{self.trip.id}/ai/conversations/{conv['id']}/messages/"
        with mock.patch("apps.ai.gemini._post", return_value=reply({"answer": "Try Jiufen.", "follow_ups": ["How long?"]})):
            res = self.client.post(url, {"content": "Day trip ideas?"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["reply"]["content"], "Try Jiufen.")
        self.assertEqual(res.data["reply"]["follow_ups"], ["How long?"])
        self.assertEqual(res.data["message"]["status"], "COMPLETE")
        with mock.patch("apps.ai.gemini._post", side_effect=urllib.error.HTTPError("u", 503, "x", {}, io.BytesIO(b""))):
            res = self.client.post(url, {"content": "Another?"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertIsNone(res.data["reply"])
        self.assertEqual(res.data["message"]["status"], "FAILED")
        self.assertEqual(res.data["error"]["code"], "ai_unavailable")

    def test_status_reports_usage(self):
        res = self.client.get(f"/api/trips/{self.trip.id}/ai/status/")
        self.assertTrue(res.data["connected"])
        self.assertEqual(res.data["usage"]["daily_limit"], 5)

    @override_settings(GEMINI_API_KEY="")
    def test_without_key_nothing_is_called(self):
        with mock.patch("apps.ai.gemini._post") as post:
            res = self.client.post(self.url, {"kind": "activities"}, format="json")
        self.assertEqual(res.data["error"]["code"], "ai_not_connected")
        post.assert_not_called()


@override_settings(**GEMINI)
class TripPlannerTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob, days=7)
        ensure_days(self.trip)
        self.days = list(ItineraryDay.objects.filter(trip=self.trip).order_by("date"))
        self.museum = SavedLocation.objects.create(trip=self.trip, name="Palace Museum")
        self.mountain = SavedLocation.objects.create(trip=self.trip, name="Elephant Mountain")
        from apps.locations.models import PlaceVote

        PlaceVote.objects.create(location=self.mountain, user=self.bob)
        self.stop = ItineraryStop.objects.create(day=self.days[1], title="Dinner booking", start_time=time(19, 0), duration_minutes=90, is_locked=True)
        self.url = f"/api/trips/{self.trip.id}/ai/trip-plans/"
        self.client.force_authenticate(self.alice)

    def payload(self):
        d0, d1 = self.days[0].date.isoformat(), self.days[1].date.isoformat()
        return {
            "summary": "Views first, culture second.",
            "days": [
                {"date": d1, "title": "Culture", "summary": "Museum day", "items": [
                    {"start_time": "10:00", "duration_minutes": 180, "title": "Palace Museum", "kind": "ACTIVITY", "place_id": self.museum.id, "reason": "Half day"},
                    {"start_time": "15:00", "duration_minutes": 90, "title": "Elephant Mountain again", "kind": "ACTIVITY", "place_id": self.mountain.id, "reason": "repeat"},
                    {"start_time": "19:00", "duration_minutes": 90, "title": "Dinner booking", "kind": "MEAL", "existing_stop_id": self.stop.id, "reason": "kept"},
                ]},
                {"date": d0, "title": "Views", "summary": "Hike and night market", "items": [
                    {"start_time": "16:00", "duration_minutes": 120, "title": "Elephant Mountain", "kind": "ACTIVITY", "place_id": self.mountain.id, "reason": "Sunset", "warnings": ["Steep stairs"]},
                    {"start_time": "19:00", "duration_minutes": 60, "title": "Night market dinner", "kind": "MEAL", "reason": "Nearby"},
                    {"start_time": "20:30", "duration_minutes": 30, "title": "Back up the mountain", "kind": "ACTIVITY", "place_id": self.mountain.id, "reason": "same place twice"},
                ]},
                {"date": "2099-01-01", "title": "Not a trip day", "summary": "", "items": [{"start_time": "10:00", "duration_minutes": 60, "title": "x", "kind": "ACTIVITY", "reason": "x"}]},
            ],
        }

    def test_one_call_drafts_each_day_without_touching_the_itinerary(self):
        with mock.patch("apps.ai.gemini._post", return_value=reply(self.payload())) as post:
            res = self.client.post(self.url, {"request": "Views and culture", "days": [self.days[0].id, self.days[1].id], "pace": "relaxed"}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(post.call_count, 1)
        sent = post.call_args.args[1]
        self.assertIn('"members_keen": 1', sent["contents"][0]["parts"][0]["text"])
        self.assertEqual(sent["generationConfig"]["maxOutputTokens"], 12288)
        plans = res.data["plans"]
        self.assertEqual([p["title"] for p in plans], ["Views", "Culture"])  # in date order; the unknown date is ignored
        self.assertTrue(all(p["batch"] == res.data["batch"] for p in plans))
        self.assertEqual([i["title"] for i in plans[0]["items"]], ["Elephant Mountain", "Night market dinner"])  # no second visit the same day
        culture = [i["title"] for i in plans[1]["items"]]
        # Elephant Mountain is already on day 1, so the repeat on day 2 is dropped; the locked stop is kept as saved.
        self.assertEqual(culture, ["Palace Museum", "Dinner booking"])
        self.assertEqual(plans[1]["items"][1]["source"], "existing")
        self.assertEqual(ItineraryStop.objects.filter(day__trip=self.trip).count(), 1)
        # The batch can be reloaded, applied day by day with the normal endpoint, then discarded.
        batch = self.client.get(f"{self.url}{res.data['batch']}/").data
        self.assertEqual(len(batch["plans"]), 2)
        applied = self.client.post(f"/api/trips/{self.trip.id}/ai/plans/{plans[0]['id']}/apply/", {}, format="json")
        self.assertEqual(len(applied.data["added"]), 2)
        self.client.delete(f"{self.url}{res.data['batch']}/")
        statuses = dict(AIDayPlan.objects.filter(batch=res.data["batch"]).values_list("title", "status"))
        self.assertEqual(statuses, {"Views": "APPLIED", "Culture": "DISCARDED"})

    def test_limits_and_privacy(self):
        with mock.patch("apps.ai.gemini._post") as post:
            too_many = self.client.post(self.url, {"days": [d.id for d in self.days[:6]]}, format="json")
            self.assertEqual(too_many.status_code, 400)
            self.assertIn("up to 5 days", too_many.data["error"]["message"])
            other = make_trip(self.bob, name="Other")
            ensure_days(other)
            foreign = self.client.post(self.url, {"days": [other.itinerary_days.first().id]}, format="json")
            self.assertEqual(foreign.status_code, 400)
        post.assert_not_called()
        with mock.patch("apps.ai.gemini._post", return_value=reply(self.payload())):
            batch = self.client.post(self.url, {"days": [self.days[0].id, self.days[1].id]}, format="json").data["batch"]
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.get(f"{self.url}{batch}/").status_code, 404)

    def test_nothing_usable_is_an_error_and_no_drafts_are_saved(self):
        empty = {"summary": "", "days": [{"date": "2099-01-01", "title": "x", "summary": "", "items": []}]}
        with mock.patch("apps.ai.gemini._post", return_value=reply(empty)):
            res = self.client.post(self.url, {"days": [self.days[0].id]}, format="json")
        self.assertEqual(res.status_code, 502)
        self.assertFalse(AIDayPlan.objects.exists())

    @override_settings(GEMINI_API_KEY="")
    def test_without_key_nothing_is_called(self):
        with mock.patch("apps.ai.gemini._post") as post:
            res = self.client.post(self.url, {}, format="json")
        self.assertEqual(res.data["error"]["code"], "ai_not_connected")
        post.assert_not_called()


class PlanTextTests(APITestCase):
    def test_internal_ids_are_removed_from_model_text(self):
        from apps.ai.services.planning import _prose

        self.assertEqual(_prose("Visiting the museum, using place id 31.", 400), "Visiting the museum.")
        self.assertEqual(_prose("The night market place id 30 with group votes.", 400), "The night market with group votes.")
        self.assertEqual(_prose("Kept as saved (stop_id: 12).", 400), "Kept as saved.")
        self.assertEqual(_prose("Lunch near Shilin, then the museum.", 400), "Lunch near Shilin, then the museum.")
