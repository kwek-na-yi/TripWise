"""Map search, provenance, routing and weather. The network is always mocked (external.fetch_json)."""

import io
import urllib.error
from datetime import timedelta
from unittest import mock

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.itinerary.models import ItineraryDay, ItineraryStop
from apps.locations.models import ProviderCall, SavedLocation

KEY = "test-geoapify-key-not-real"
GEO = override_settings(GEOAPIFY_API_KEY=KEY, PLACES_PROVIDER="geoapify")
FETCH = "apps.locations.external.fetch_json"

SEARCH_RESPONSE = {
    "results": [
        {"name": "Taipei 101", "formatted": "Taipei 101, No. 7, Section 5, Xinyi Road, Taipei, Taiwan", "lat": 25.033976, "lon": 121.564472,
         "place_id": "abc123", "result_type": "amenity", "category": "tourism.attraction"},
        {"name": "Xinyi District", "formatted": "Xinyi District, Taipei, Taiwan", "lat": 25.033, "lon": 121.567, "place_id": "d1", "result_type": "district"},
        {"name": "No coordinates", "formatted": "Somewhere", "place_id": "x"},
    ]
}

ROUTE_RESPONSE = {
    "type": "FeatureCollection",
    "features": [{
        "type": "Feature",
        "properties": {"mode": "walk", "distance": 2150, "time": 1620, "legs": [{"distance": 1200, "time": 900}, {"distance": 950, "time": 720}]},
        "geometry": {"type": "MultiLineString", "coordinates": [[[121.56, 25.03], [121.565, 25.034]], [[121.565, 25.034], [121.57, 25.04]]]},
    }],
}


def http_error(code):
    return urllib.error.HTTPError("u", code, "x", {}, io.BytesIO(b""))


class MapTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob, start=timezone.localdate() + timedelta(days=2), days=4)
        self.base = f"/api/trips/{self.trip.id}"
        self.client.force_authenticate(self.alice)

    def place(self, name, lat=None, lng=None, **extra):
        return SavedLocation.objects.create(trip=self.trip, name=name, latitude=lat, longitude=lng, added_by=self.alice, **extra)

    # --- Without a key --------------------------------------------------------------------
    def test_without_key_everything_degrades_honestly(self):
        with mock.patch(FETCH) as fetch:
            status = self.client.get(f"{self.base}/map/status/").data
            search = self.client.get(f"{self.base}/places/search/", {"q": "Taipei 101"}).data
            day = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date)
            route = self.client.post(f"{self.base}/map/days/{day.id}/route/", {}, format="json").data
        fetch.assert_not_called()
        self.assertFalse(status["search"])
        self.assertFalse(status["routing"])
        self.assertIn("GEOAPIFY_API_KEY", status["setup_hint"])
        self.assertIsNone(status["center"])  # no places, no geocoder: no made-up starting point
        self.assertFalse(search["enabled"])
        self.assertEqual(search["results"], [])
        self.assertFalse(route["available"])
        self.assertEqual(route["reason"], "not_configured")
        self.assertNotIn("geometry", route)

    # --- Search ---------------------------------------------------------------------------
    @GEO
    def test_search_returns_exact_and_flags_approximate_results(self):
        self.place("Hotel", "25.04", "121.55")
        with mock.patch(FETCH, return_value=SEARCH_RESPONSE) as fetch:
            res = self.client.get(f"{self.base}/places/search/", {"q": "Taipei 101"})
        self.assertEqual(res.status_code, 200)
        results = res.data["results"]
        self.assertEqual(len(results), 2)  # the result without coordinates is dropped, never invented
        exact, area = results
        self.assertEqual((exact["latitude"], exact["longitude"]), (25.033976, 121.564472))
        self.assertTrue(exact["precise"])
        self.assertEqual(exact["category"], "ATTRACTION")
        self.assertFalse(area["precise"])
        self.assertIn("not an exact spot", area["area_note"])
        params = fetch.call_args.args[1]
        self.assertEqual(params["apiKey"], KEY)
        self.assertTrue(params["bias"].startswith("proximity:121.55"))  # biased towards the trip
        self.assertNotIn(KEY, str(res.data))  # the key never reaches the browser
        with mock.patch(FETCH) as fetch:  # identical search is served from cache
            self.client.get(f"{self.base}/places/search/", {"q": "taipei 101 "})
        fetch.assert_not_called()

    @GEO
    def test_search_errors_are_friendly(self):
        for code, status, err in ((401, 503, "provider_key_rejected"), (429, 429, "provider_limit"), (500, 503, "provider_unavailable")):
            with mock.patch(FETCH, side_effect=http_error(code)):
                res = self.client.get(f"{self.base}/places/search/", {"q": f"query {code}"})
            self.assertEqual(res.status_code, status)
            self.assertEqual(res.data["error"]["code"], err)
            expected = "GEOAPIFY_API_KEY" if code == 401 else "minute" if code == 429 else "pin places"
            self.assertIn(expected, res.data["error"]["message"])
        with mock.patch(FETCH, side_effect=urllib.error.URLError("down")):
            self.assertEqual(self.client.get(f"{self.base}/places/search/", {"q": "offline"}).status_code, 503)

    @GEO
    @override_settings(GEOAPIFY_DAILY_LIMIT=1)
    def test_daily_limit_stops_calls(self):
        ProviderCall.objects.create(provider="geoapify", kind="search")
        with mock.patch(FETCH) as fetch:
            res = self.client.get(f"{self.base}/places/search/", {"q": "anything"})
        fetch.assert_not_called()
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.data["error"]["code"], "provider_limit")

    # --- Provenance -----------------------------------------------------------------------
    def test_coordinate_provenance(self):
        url = f"{self.base}/locations/"
        found = self.client.post(url, {"name": "Taipei 101", "latitude": "25.033976", "longitude": "121.564472", "coordinate_source": "SEARCH",
                                       "external_place_id": "abc123", "category": "ATTRACTION"}, format="json").data
        self.assertEqual((found["coordinate_source"], found["data_source"], found["provider"]), ("SEARCH", "EXTERNAL", "geoapify"))
        self.assertEqual(found["latitude"], "25.033976")  # stored exactly as selected
        moved = self.client.patch(f"{url}{found['id']}/", {"latitude": "25.034100", "longitude": "121.564600", "coordinate_source": "PIN"}, format="json").data
        self.assertEqual((moved["coordinate_source"], moved["data_source"]), ("PIN", "USER"))
        claimed = self.client.post(url, {"name": "X", "latitude": "1", "longitude": "1", "coordinate_source": "SEARCH"}, format="json").data
        self.assertEqual((claimed["coordinate_source"], claimed["data_source"]), ("MANUAL", "USER"))  # no search id → not a search result
        bare = self.client.post(url, {"name": "Unplaced"}, format="json").data
        self.assertEqual(bare["coordinate_source"], "")
        # Another member marking it visited is still allowed (collaborative fields only).
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.patch(f"{url}{found['id']}/", {"visited": True}, format="json").status_code, 200)

    def test_places_list_shows_itinerary_days_and_follows_stop_changes(self):
        a, b = self.place("Museum", "25.1", "121.5"), self.place("Market", "25.2", "121.6")
        day2 = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date + timedelta(days=1))
        stop = ItineraryStop.objects.create(day=day2, position=0, title="Visit", location=a)
        days = {p["name"]: p["days"] for p in self.client.get(f"{self.base}/locations/").data}
        self.assertEqual([d["index"] for d in days["Museum"]], [2])
        self.assertEqual(days["Market"], [])
        self.client.patch(f"{self.base}/itinerary/stops/{stop.id}/", {"location": b.id}, format="json")
        days = {p["name"]: p["days"] for p in self.client.get(f"{self.base}/locations/").data}
        self.assertEqual(days["Museum"], [])
        self.assertEqual([d["index"] for d in days["Market"]], [2])

    # --- Routing --------------------------------------------------------------------------
    @GEO
    def test_route_follows_itinerary_order_and_is_cached(self):
        day = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date)
        p1, p2, p3 = self.place("A", "25.03", "121.56"), self.place("B", "25.034", "121.565"), self.place("C", "25.04", "121.57")
        s1 = ItineraryStop.objects.create(day=day, position=0, title="A", location=p1)
        s_none = ItineraryStop.objects.create(day=day, position=1, title="Lunch somewhere")
        s2 = ItineraryStop.objects.create(day=day, position=2, title="B", location=p2)
        s3 = ItineraryStop.objects.create(day=day, position=3, title="C", location=p3)
        with mock.patch(FETCH, return_value=ROUTE_RESPONSE) as fetch:
            res = self.client.post(f"{self.base}/map/days/{day.id}/route/", {"mode": "walk"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        r = res.data
        self.assertTrue(r["available"])
        self.assertEqual(r["stop_ids"], [s1.id, s2.id, s3.id])
        self.assertEqual(r["skipped_stop_ids"], [s_none.id])
        self.assertEqual((r["distance_m"], r["duration_s"]), (2150, 1620))
        self.assertEqual(r["legs"][0]["from_stop"], s1.id)
        self.assertEqual(r["legs"][1]["to_stop"], s3.id)
        self.assertEqual(r["geometry"]["type"], "MultiLineString")
        self.assertEqual(fetch.call_args.args[1]["waypoints"], "25.03,121.56|25.034,121.565|25.04,121.57")
        with mock.patch(FETCH) as fetch:
            again = self.client.post(f"{self.base}/map/days/{day.id}/route/", {"mode": "walk"}, format="json").data
        fetch.assert_not_called()
        self.assertTrue(again["cached"])
        # Three waypoints cost Geoapify two credits; the cached repeat costs nothing.
        self.assertEqual(self.client.get(f"{self.base}/map/status/").data["credits_today"], 2)

    @GEO
    @override_settings(GEOAPIFY_DAILY_LIMIT=3)
    def test_daily_limit_counts_route_credits_not_calls(self):
        ProviderCall.objects.create(provider="geoapify", kind="search", credits=1)
        day = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date)
        for i, name in enumerate("ABCD"):
            ItineraryStop.objects.create(day=day, position=i, title=name, location=self.place(name, f"25.0{i}", "121.56"))
        with mock.patch(FETCH, return_value=ROUTE_RESPONSE) as fetch:  # 4 stops = 3 credits; 1 + 3 > 3
            res = self.client.post(f"{self.base}/map/days/{day.id}/route/", {"mode": "walk"}, format="json")
        fetch.assert_not_called()
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.data["error"]["code"], "provider_limit")

    @GEO
    def test_long_routes_record_geoapify_distance_credits(self):
        day = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date)
        ItineraryStop.objects.create(day=day, position=0, title="A", location=self.place("A", "25.03", "121.56"))
        ItineraryStop.objects.create(day=day, position=1, title="B", location=self.place("B", "22.62", "120.30"))
        long_route = {"features": [{**ROUTE_RESPONSE["features"][0], "properties": {"distance": 1_100_000, "time": 40000, "legs": [{"distance": 1_100_000, "time": 40000}]}}]}
        with mock.patch(FETCH, return_value=long_route):
            self.assertEqual(self.client.post(f"{self.base}/map/days/{day.id}/route/", {"mode": "drive"}, format="json").status_code, 200)
        self.assertEqual(self.client.get(f"{self.base}/map/status/").data["credits_today"], 3)  # 1 pair + 2 × 500 km

    # --- Comparing ways to travel between two stops ------------------------------------------
    def _leg(self):
        day = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date)
        a = ItineraryStop.objects.create(day=day, position=0, title="A", location=self.place("A", "25.03", "121.56"))
        b = ItineraryStop.objects.create(day=day, position=1, title="B", location=self.place("B", "25.04", "121.57"))
        return a, b

    @GEO
    def test_compare_returns_real_routes_per_mode_and_reports_failures_separately(self):
        a, b = self._leg()

        def fake(*args, **kw):
            params = args[1]
            if params["mode"] == "transit":
                return {"features": []}  # no public transport route found
            t = {"walk": 1500, "bicycle": 500, "drive": 420}[params["mode"]]
            return {"features": [{**ROUTE_RESPONSE["features"][0], "properties": {"distance": 1800, "time": t, "legs": [{"distance": 1800, "time": t}]}}]}

        with mock.patch(FETCH, side_effect=fake) as fetch:
            res = self.client.post(f"{self.base}/map/legs/compare/", {"from_stop": a.id, "to_stop": b.id}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(fetch.call_count, 4)
        opts = {o["mode"]: o for o in res.data["options"]}
        self.assertEqual((opts["walk"]["duration_s"], opts["bicycle"]["duration_s"], opts["drive"]["duration_s"]), (1500, 500, 420))
        self.assertFalse(opts["transit"]["available"])
        self.assertIn("No route", opts["transit"]["message"])
        self.assertEqual(self.client.get(f"{self.base}/map/status/").data["credits_today"], 4)  # one per mode that was asked

    @GEO
    def test_compare_marks_transit_as_approximate(self):
        a, b = self._leg()
        with mock.patch(FETCH, return_value=ROUTE_RESPONSE):
            res = self.client.post(f"{self.base}/map/legs/compare/", {"from_stop": a.id, "to_stop": b.id, "modes": ["transit"]}, format="json")
        self.assertTrue(res.data["options"][0]["approximate"])

    def test_compare_without_provider_or_locations_estimates_nothing(self):
        a, b = self._leg()
        with mock.patch(FETCH) as fetch:
            res = self.client.post(f"{self.base}/map/legs/compare/", {"from_stop": a.id, "to_stop": b.id}, format="json")
        fetch.assert_not_called()
        self.assertEqual((res.data["available"], res.data["reason"], res.data["options"]), (False, "not_configured", []))
        with GEO:
            b.location = None
            b.save()
            res = self.client.post(f"{self.base}/map/legs/compare/", {"from_stop": a.id, "to_stop": b.id}, format="json")
        self.assertEqual(res.data["reason"], "missing_location")
        other = make_trip(self.bob, name="Other")
        foreign = ItineraryStop.objects.create(day=ItineraryDay.objects.create(trip=other, date=other.start_date), title="X")
        self.assertEqual(self.client.post(f"{self.base}/map/legs/compare/", {"from_stop": a.id, "to_stop": foreign.id}, format="json").status_code, 404)

    @GEO
    def test_route_needs_two_places_and_valid_provider_data(self):
        day = ItineraryDay.objects.create(trip=self.trip, date=self.trip.start_date)
        ItineraryStop.objects.create(day=day, position=0, title="A", location=self.place("A", "25.03", "121.56"))
        with mock.patch(FETCH) as fetch:
            res = self.client.post(f"{self.base}/map/days/{day.id}/route/", {}, format="json").data
        fetch.assert_not_called()
        self.assertEqual(res["reason"], "too_few_places")
        ItineraryStop.objects.create(day=day, position=1, title="B", location=self.place("B", "25.04", "121.57"))
        with mock.patch(FETCH, return_value={"features": []}):
            res = self.client.post(f"{self.base}/map/days/{day.id}/route/", {"mode": "drive"}, format="json")
        self.assertEqual(res.status_code, 503)  # no route → no line drawn, nothing estimated
        self.assertEqual(self.client.post(f"{self.base}/map/days/{day.id}/route/", {"mode": "teleport"}, format="json").status_code, 400)

    # --- Weather --------------------------------------------------------------------------
    @override_settings(WEATHER_PROVIDER="open-meteo")
    def test_weather_forecast_is_cached_and_flags_rain(self):
        self.place("Hotel", "25.04", "121.55")
        start = self.trip.start_date
        forecast = {"daily": {
            "time": [(start + timedelta(days=i)).isoformat() for i in range(4)],
            "weather_code": [0, 63, 2, None], "temperature_2m_max": [28, 24, 27, None], "temperature_2m_min": [21, 20, 21, None],
            "precipitation_probability_max": [5, 80, 20, None], "precipitation_sum": [0, 12.5, 0, None],
        }}
        with mock.patch(FETCH, return_value=forecast) as fetch:
            w = self.client.get(f"{self.base}/weather/").data
        self.assertTrue(w["available"])
        self.assertEqual(w["location"]["basis"], "saved_places")
        self.assertEqual([d["wet"] for d in w["days"]], [False, True, False, False])
        self.assertEqual(w["days"][1]["summary"], "Rain")
        self.assertEqual(w["days"][3]["summary"], "—")  # missing data is shown as missing
        self.assertIn("Open-Meteo", w["attribution"])
        self.assertEqual(fetch.call_args.args[1]["start_date"], start.isoformat())
        with mock.patch(FETCH) as fetch:
            self.client.get(f"{self.base}/weather/")
        fetch.assert_not_called()

    @override_settings(WEATHER_PROVIDER="open-meteo")
    def test_weather_outside_window_and_failures(self):
        far = make_trip(self.alice, name="Later", start=timezone.localdate() + timedelta(days=60))
        SavedLocation.objects.create(trip=far, name="Hotel", latitude="25", longitude="121")
        with mock.patch(FETCH) as fetch:
            w = self.client.get(f"/api/trips/{far.id}/weather/").data
        fetch.assert_not_called()
        self.assertFalse(w["available"])
        self.assertIn("16 days", w["message"])
        self.place("Hotel", "25.04", "121.55")
        with mock.patch(FETCH, side_effect=urllib.error.URLError("down")):
            w = self.client.get(f"{self.base}/weather/")
        self.assertEqual(w.status_code, 200)
        self.assertFalse(w.data["available"])

    @override_settings(WEATHER_PROVIDER="open-meteo")
    def test_map_opens_at_saved_places_or_destination(self):
        geo = {"results": [{"name": "Taipei", "latitude": 25.05, "longitude": 121.53, "country": "Taiwan"}]}
        with mock.patch(FETCH, return_value=geo) as fetch:
            centre = self.client.get(f"{self.base}/map/status/").data["center"]
        self.assertEqual((centre["latitude"], centre["longitude"]), (25.05, 121.53))
        self.assertEqual(fetch.call_args.args[1]["name"], "Taipei")
        self.place("Hotel", "25.04", "121.55")
        with mock.patch(FETCH) as fetch:
            centre = self.client.get(f"{self.base}/map/status/").data["center"]
        fetch.assert_not_called()
        self.assertEqual(centre["label"], "Your saved places")

    def test_weather_off_without_provider(self):
        with mock.patch(FETCH) as fetch:
            w = self.client.get(f"{self.base}/weather/").data
        fetch.assert_not_called()
        self.assertFalse(w["available"])

    # --- Access ---------------------------------------------------------------------------
    @GEO
    def test_trip_scoping(self):
        other = make_trip(make_user("carol@example.com", "Carol"), name="Not ours")
        other_day = ItineraryDay.objects.create(trip=other, date=other.start_date)
        with mock.patch(FETCH) as fetch:
            self.assertEqual(self.client.post(f"{self.base}/map/days/{other_day.id}/route/", {}, format="json").status_code, 404)
            self.client.force_authenticate(make_user("out@example.com"))
            for path in ("/map/status/", "/places/search/?q=taipei", "/weather/", "/locations/"):
                self.assertEqual(self.client.get(f"{self.base}{path}").status_code, 404, path)
        fetch.assert_not_called()
