"""Place photos from Wikipedia/Commons. The network is always mocked (external.fetch_json)."""

import urllib.error
from unittest.mock import patch

from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.locations.models import ProviderCall, SavedLocation
from apps.locations.photos import names_match

FETCH = "apps.locations.external.fetch_json"


def fake_wikimedia(geo=None, pageimage="Taipei_101.jpg", on_commons=True, license_name="CC BY-SA 4.0", p18=None):
    geo = geo if geo is not None else [{"pageid": 1, "title": "Taipei 101", "dist": 40}]

    def fetch(url, params, timeout):
        if params.get("list") == "geosearch":
            return {"query": {"geosearch": geo}}
        if params.get("prop") == "pageimages|info|pageprops":
            return {"query": {"pages": [{"pageid": 1, "pageimage": pageimage, "fullurl": "https://en.wikipedia.org/wiki/Taipei_101", "pageprops": {"wikibase_item": f"Q{params['pageids']}"}}]}}
        if "wikidata" in url:
            fetch.asked.append(params["entity"])
            return {"claims": {"P18": [{"mainsnak": {"datavalue": {"value": p18}}}]} if p18 else {}}
        if "commons" in url:
            if not on_commons:
                return {"query": {"pages": [{"title": f"File:{pageimage}", "missing": True}]}}
            return {
                "query": {
                    "pages": [
                        {
                            "imageinfo": [
                                {
                                    "thumburl": "https://upload.wikimedia.org/thumb/Taipei_101.jpg",
                                    "descriptionurl": "https://commons.wikimedia.org/wiki/File:Taipei_101.jpg",
                                    "extmetadata": {"Artist": {"value": '<a href="x">Jane <b>Doe</b></a>'}, "LicenseShortName": {"value": license_name}, "LicenseUrl": {"value": "https://creativecommons.org/licenses/by-sa/4.0"}},
                                }
                            ]
                        }
                    ]
                }
            }
        raise AssertionError(url)

    fetch.asked = []
    return fetch


class NameMatchTests(APITestCase):
    def test_matches(self):
        self.assertTrue(names_match("Taipei 101", "Taipei 101"))
        self.assertTrue(names_match("Visit Taipei 101", "Taipei 101"))
        self.assertTrue(names_match("Raohe Night Market", "Raohe Street Night Market"))
        self.assertTrue(names_match("Chun Shui Tang", "Chun Shui Tang (restaurant)"))

    def test_rejects_neighbours_and_one_word_overlaps(self):
        self.assertFalse(names_match("Shilin Night Market", "Shilin District"))
        self.assertFalse(names_match("Taipei 101", "German Institute, Taipei"))
        self.assertFalse(names_match("Market", "Raohe Street Night Market"))


class PlacePhotoTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        self.url = f"/api/trips/{self.trip.id}/locations/photos/"
        self.client.force_authenticate(self.alice)

    def place(self, name="Taipei 101", lat=25.0340, lng=121.5645, **extra):
        return SavedLocation.objects.create(trip=self.trip, name=name, latitude=lat, longitude=lng, added_by=self.alice, **extra)

    def test_attaches_a_commons_photo_with_credit_and_licence(self):
        loc = self.place()
        with patch(FETCH, side_effect=fake_wikimedia()):
            r = self.client.post(self.url)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data, {"checked": 1, "found": 1, "remaining": 0})
        loc.refresh_from_db()
        self.assertEqual(loc.photo_url, "https://upload.wikimedia.org/thumb/Taipei_101.jpg")
        self.assertEqual(loc.photo_credit, "Jane Doe")
        self.assertEqual(loc.photo_license, "CC BY-SA 4.0")
        self.assertEqual(loc.reference_url, "https://en.wikipedia.org/wiki/Taipei_101")
        self.assertIsNotNone(loc.photo_checked_at)
        # Shown on the place itself.
        r = self.client.get(f"/api/trips/{self.trip.id}/locations/{loc.id}/")
        self.assertEqual(r.data["photo_license"], "CC BY-SA 4.0")

    def test_no_photo_when_the_nearby_article_is_a_different_place(self):
        loc = self.place()
        with patch(FETCH, side_effect=fake_wikimedia(geo=[{"pageid": 9, "title": "German Institute, Taipei", "dist": 30}])):
            r = self.client.post(self.url)
        self.assertEqual(r.data["found"], 0)
        loc.refresh_from_db()
        self.assertEqual(loc.photo_url, "")
        self.assertIsNotNone(loc.photo_checked_at)  # checked, so not asked again

    def test_prefers_the_wikidata_photo_and_skips_logos(self):
        loc = self.place()
        fake = fake_wikimedia(pageimage="Taipei_101_logo.svg", p18="Taipei 101 from Xiangshan.jpg")
        with patch(FETCH, side_effect=fake):
            self.client.post(self.url)
        self.assertEqual(fake.asked, ["Q1"])
        loc.refresh_from_db()
        self.assertTrue(loc.photo_url)
        # Only a logo available: no photo rather than a misleading one.
        loc2 = self.place(name="Taipei 101 Mall", lat=25.0400, lng=121.5700)
        with patch(FETCH, side_effect=fake_wikimedia(geo=[{"pageid": 2, "title": "Taipei 101 Mall", "dist": 5}], pageimage="Taipei_101_logo.svg")):
            self.client.post(self.url)
        loc2.refresh_from_db()
        self.assertEqual(loc2.photo_url, "")

    def test_non_free_local_files_are_rejected(self):
        loc = self.place()
        with patch(FETCH, side_effect=fake_wikimedia(on_commons=False)):
            self.client.post(self.url)
        loc.refresh_from_db()
        self.assertEqual(loc.photo_url, "")

    def test_places_without_exact_coordinates_are_never_looked_up(self):
        self.place(name="Somewhere", lat=None, lng=None)
        self.place(name="Xinyi District", approximate=True)
        with patch(FETCH) as fetch:
            r = self.client.post(self.url)
        fetch.assert_not_called()
        self.assertEqual(r.data, {"checked": 0, "found": 0, "remaining": 0})

    def test_results_are_cached_and_a_second_visit_makes_no_calls(self):
        self.place()
        with patch(FETCH, side_effect=fake_wikimedia()):
            self.client.post(self.url)
        with patch(FETCH) as fetch:
            self.client.post(self.url)
        fetch.assert_not_called()

    def test_provider_failure_leaves_places_unchecked(self):
        loc = self.place()
        with patch(FETCH, side_effect=urllib.error.URLError("down")):
            r = self.client.post(self.url)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["checked"], 0)
        loc.refresh_from_db()
        self.assertIsNone(loc.photo_checked_at)
        self.assertTrue(ProviderCall.objects.filter(provider="wikimedia", ok=False).exists())

    def test_renaming_or_moving_a_place_clears_its_photo(self):
        loc = self.place()
        with patch(FETCH, side_effect=fake_wikimedia()):
            self.client.post(self.url)
        r = self.client.patch(f"/api/trips/{self.trip.id}/locations/{loc.id}/", {"name": "Ximending", "latitude": "25.042100", "longitude": "121.507900"}, format="json")
        self.assertEqual(r.status_code, 200)
        loc.refresh_from_db()
        self.assertEqual(loc.photo_url, "")
        self.assertIsNone(loc.photo_checked_at)
        # Notes alone keep it.
        with patch(FETCH, side_effect=fake_wikimedia(geo=[{"pageid": 1, "title": "Ximending", "dist": 10}])):
            self.client.post(self.url)
        self.client.patch(f"/api/trips/{self.trip.id}/locations/{loc.id}/", {"notes": "Go at dusk"}, format="json")
        loc.refresh_from_db()
        self.assertTrue(loc.photo_url)

    def test_photo_fields_cannot_be_set_by_members(self):
        loc = self.place()
        self.client.patch(f"/api/trips/{self.trip.id}/locations/{loc.id}/", {"photo_url": "https://evil.example/x.jpg"}, format="json")
        loc.refresh_from_db()
        self.assertEqual(loc.photo_url, "")

    def test_non_members_cannot_trigger_lookups(self):
        outsider = make_user("eve@example.com", "Eve")
        self.client.force_authenticate(outsider)
        self.assertIn(self.client.post(self.url).status_code, (403, 404))


def fake_city(coords=(25.0375, 121.5637), missing=False):
    def fetch(url, params, timeout):
        if "open-meteo" in url:
            return {"results": [{"name": "Taipei", "country": "Taiwan", "latitude": 25.0478, "longitude": 121.5319}]}
        if params.get("titles") and "wikipedia" in url:
            if missing:
                return {"query": {"pages": [{"title": params["titles"], "missing": True}]}}
            page = {"pageid": 5, "title": "Taipei", "fullurl": "https://en.wikipedia.org/wiki/Taipei", "pageimage": "Taipei_skyline.jpg", "pageprops": {"wikibase_item": "Q1867"}}
            if coords:
                page["coordinates"] = [{"lat": coords[0], "lon": coords[1]}]
            return {"query": {"pages": [page]}}
        if "wikidata" in url:
            return {"claims": {}}
        return fake_wikimedia()(url, params, timeout)

    return fetch


class DestinationPhotoTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.trip = make_trip(self.alice)
        self.trip.destination = "Taipei, Taiwan"
        self.trip.save()
        self.client.force_authenticate(self.alice)

    def test_city_photo_is_attached_when_the_article_is_at_the_destination(self):
        with patch(FETCH, side_effect=fake_city()):
            r = self.client.post("/api/trips/cover-photos/")
        self.assertEqual(r.data, {"checked": 1, "remaining": 0})
        self.trip.refresh_from_db()
        self.assertEqual(self.trip.destination_photo["license"], "CC BY-SA 4.0")
        self.assertEqual(self.trip.destination_photo["reference_url"], "https://en.wikipedia.org/wiki/Taipei")
        r = self.client.get(f"/api/trips/{self.trip.id}/")
        self.assertEqual(r.data["destination_photo"]["credit"], "Jane Doe")

    def test_same_name_far_away_or_without_coordinates_gets_no_photo(self):
        for fake in (fake_city(coords=(48.85, 2.35)), fake_city(coords=None), fake_city(missing=True)):
            self.trip.destination_photo, self.trip.destination_photo_checked_at = {}, None
            self.trip.save()
            with patch(FETCH, side_effect=fake):
                self.client.post("/api/trips/cover-photos/")
            self.trip.refresh_from_db()
            self.assertEqual(self.trip.destination_photo, {})
            self.assertIsNotNone(self.trip.destination_photo_checked_at)

    def test_changing_the_destination_looks_it_up_again(self):
        with patch(FETCH, side_effect=fake_city()):
            self.client.post("/api/trips/cover-photos/")
        r = self.client.patch(f"/api/trips/{self.trip.id}/", {"destination": "Kyoto, Japan"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.trip.refresh_from_db()
        self.assertEqual(self.trip.destination_photo, {})
        self.assertIsNone(self.trip.destination_photo_checked_at)

    def test_only_your_own_trips_are_looked_up(self):
        other = make_trip(make_user("bob@example.com", "Bob"))
        with patch(FETCH, side_effect=fake_city()):
            self.client.post("/api/trips/cover-photos/")
        other.refresh_from_db()
        self.assertIsNone(other.destination_photo_checked_at)
