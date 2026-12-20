"""Destination lookup for trip setup. The network is always mocked."""

from unittest.mock import patch

from rest_framework.test import APITestCase

from apps.core.testing import make_user

FETCH = "apps.locations.external.fetch_json"


def geo(country_code, name="Kyoto", country="Japan"):
    return lambda url, params, timeout: {"results": [{"name": name, "country": country, "country_code": country_code, "latitude": 35.0, "longitude": 135.7}]}


class DestinationLookupTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(make_user("a@example.com", "A"))

    def test_suggests_the_local_currency(self):
        with patch(FETCH, side_effect=geo("JP")):
            r = self.client.get("/api/destinations/lookup/", {"q": "Kyoto, Japan"})
        self.assertEqual(r.data, {"found": True, "label": "Kyoto, Japan", "country": "Japan", "currency": "JPY"})

    def test_eurozone_and_unknown_countries(self):
        with patch(FETCH, side_effect=geo("FR", "Paris", "France")):
            self.assertEqual(self.client.get("/api/destinations/lookup/", {"q": "Paris"}).data["currency"], "EUR")
        with patch(FETCH, side_effect=geo("IS", "Reykjavik", "Iceland")):
            r = self.client.get("/api/destinations/lookup/", {"q": "Reykjavik"})
        self.assertTrue(r.data["found"])
        self.assertIsNone(r.data["currency"])  # ISK isn't supported: no guess

    def test_not_found_and_provider_down(self):
        with patch(FETCH, return_value={}):
            self.assertEqual(self.client.get("/api/destinations/lookup/", {"q": "Nowhereville"}).data, {"found": False})
        import urllib.error

        with patch(FETCH, side_effect=urllib.error.URLError("down")):
            r = self.client.get("/api/destinations/lookup/", {"q": "Somewhere else"})
        self.assertEqual(r.data, {"found": False, "unavailable": True})

    def test_requires_sign_in(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/destinations/lookup/", {"q": "Kyoto"}).status_code, 401)
