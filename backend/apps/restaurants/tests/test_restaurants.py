from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.locations.models import SavedLocation
from apps.restaurants.models import Restaurant


class RestaurantTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.carol = make_user("carol@example.com", "Carol")
        self.trip = make_trip(self.alice, self.bob, self.carol)
        self.url = f"/api/trips/{self.trip.id}/restaurants/"
        self.client.force_authenticate(self.alice)

    def create(self, **body):
        res = self.client.post(self.url, {"name": "Din Tai Fung", "cuisine": "Taiwanese", "price_level": 2, **body}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_create_creates_saved_location(self):
        r = self.create(address="Xinyi Rd", latitude="25.033", longitude="121.564", category="RESTAURANT", hours_note="11:00–21:00 per their site")
        loc = SavedLocation.objects.get(pk=r["location_id"])
        self.assertEqual(loc.trip_id, self.trip.id)
        self.assertEqual(loc.data_source, "USER")
        self.assertEqual(r["data_source"], "USER")
        self.assertIsNone(r["verified_rating"])
        self.assertTrue(self.client.get(f"/api/trips/{self.trip.id}/locations/{loc.id}/").data["is_restaurant"])

    def test_validation(self):
        self.assertEqual(self.client.post(self.url, {"name": " "}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.url, {"name": "X", "price_level": 5}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.url, {"name": "X", "latitude": "25"}, format="json").status_code, 400)
        self.assertEqual(self.client.post(self.url, {"name": "X", "category": "ATTRACTION"}, format="json").status_code, 400)
        # verified fields are read-only
        r = self.create(verified_rating="4.9")
        self.assertIsNone(r["verified_rating"])

    def test_votes_and_ordering(self):
        a = self.create(name="A")
        b = self.create(name="B")
        for u in (self.bob, self.carol):
            self.client.force_authenticate(u)
            self.client.post(f"{self.url}{b['id']}/vote/", {"value": 1}, format="json")
        self.client.force_authenticate(self.alice)
        res = self.client.post(f"{self.url}{a['id']}/vote/", {"value": -1}, format="json")
        self.assertEqual(res.data["votes"], {"up": 0, "down": 1, "score": -1, "mine": -1})
        res = self.client.post(f"{self.url}{a['id']}/vote/", {"value": 1}, format="json")  # change vote
        self.assertEqual(res.data["votes"]["score"], 1)
        self.assertEqual([r["name"] for r in self.client.get(self.url).data], ["B", "A"])
        res = self.client.post(f"{self.url}{a['id']}/vote/", {"value": 0}, format="json")  # clear vote
        self.assertEqual(res.data["votes"]["mine"], 0)
        self.assertEqual(self.client.post(f"{self.url}{a['id']}/vote/", {"value": 3}, format="json").status_code, 400)

    def test_wishlist_is_personal(self):
        r = self.create()
        res = self.client.post(f"{self.url}{r['id']}/wishlist/")
        self.assertTrue(res.data["wishlist"]["mine"])
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.get(self.url, {"wishlist": 1}).data, [])
        self.client.force_authenticate(self.alice)
        self.assertEqual(len(self.client.get(self.url, {"wishlist": 1}).data), 1)
        self.assertFalse(self.client.delete(f"{self.url}{r['id']}/wishlist/").data["wishlist"]["mine"])

    def test_edit_permissions(self):
        r = self.create()
        self.client.force_authenticate(self.bob)
        res = self.client.patch(f"{self.url}{r['id']}/", {"visited": True, "notes": "Get the xiao long bao", "status": "BOOKED"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["visited"])
        self.assertEqual(res.data["status"], "BOOKED")
        self.assertEqual(self.client.patch(f"{self.url}{r['id']}/", {"cuisine": "Other"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{self.url}{r['id']}/").status_code, 403)
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.patch(f"{self.url}{r['id']}/", {"name": "Din Tai Fung 101"}, format="json").data["name"], "Din Tai Fung 101")
        self.assertEqual(self.client.delete(f"{self.url}{r['id']}/").status_code, 204)
        self.assertFalse(SavedLocation.objects.filter(pk=r["location_id"]).exists())
        self.assertFalse(Restaurant.objects.exists())

    def test_filters_compare_and_summary(self):
        a = self.create(name="Cafe", category="CAFE", price_level=1)
        self.create(name="Market", category="NIGHT_MARKET", price_level=1, status="SHORTLIST")
        c = self.create(name="Fancy", price_level=4)
        self.assertEqual([r["name"] for r in self.client.get(self.url, {"category": "CAFE"}).data], ["Cafe"])
        self.assertEqual(len(self.client.get(self.url, {"price": 1}).data), 2)
        self.assertEqual(len(self.client.get(self.url, {"search": "fan"}).data), 1)
        self.assertEqual({r["id"] for r in self.client.get(self.url, {"ids": f"{a['id']},{c['id']}"}).data}, {a["id"], c["id"]})
        s = self.client.get(f"{self.url}summary/").data
        self.assertEqual(s["total"], 3)
        self.assertEqual(s["shortlisted"], 1)

    def test_outsider_blocked(self):
        r = self.create()
        self.client.force_authenticate(make_user("out@example.com"))
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.post(f"{self.url}{r['id']}/vote/", {"value": 1}, format="json").status_code, 404)
