from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user


class LocationTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        self.url = f"/api/trips/{self.trip.id}/locations/"
        self.client.force_authenticate(self.alice)

    def test_create_and_validate(self):
        res = self.client.post(self.url, {"name": "Taipei 101", "latitude": "25.033964", "longitude": "121.564468", "category": "ATTRACTION"}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["data_source"], "USER")
        self.assertEqual(self.client.post(self.url, {"name": "X", "latitude": "25"}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.url, {"name": "X", "latitude": "95", "longitude": "1"}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.url, {"name": " "}, format="json").status_code, 400)

    def test_edit_rules(self):
        loc = self.client.post(self.url, {"name": "Park"}, format="json").data
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.patch(f"{self.url}{loc['id']}/", {"visited": True}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(f"{self.url}{loc['id']}/", {"name": "Mine"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{self.url}{loc['id']}/").status_code, 403)
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.delete(f"{self.url}{loc['id']}/").status_code, 204)

    def test_places_search_disabled_without_provider(self):
        res = self.client.get("/api/places/search/", {"q": "taipei"})
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["enabled"])
        self.assertEqual(res.data["results"], [])

    def test_outsider(self):
        self.client.force_authenticate(make_user("out@example.com"))
        self.assertEqual(self.client.get(self.url).status_code, 404)
