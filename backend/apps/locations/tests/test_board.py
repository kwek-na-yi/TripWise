from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.locations.models import PlaceComment, SavedLocation
from apps.notifications.models import Notification
from apps.restaurants.models import Restaurant, RestaurantVote


class DiscoveryBoardTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.carol = make_user("carol@example.com", "Carol")
        self.trip = make_trip(self.alice, self.bob)
        self.base = f"/api/trips/{self.trip.id}"
        self.client.force_authenticate(self.alice)

    def place(self, name, lat=None, lng=None, by=None, **extra):
        return SavedLocation.objects.create(trip=self.trip, name=name, latitude=lat, longitude=lng, added_by=by or self.alice, **extra)

    def test_duplicate_by_name_nearby_is_refused_with_the_existing_place(self):
        self.place("Taipei 101", 25.0340, 121.5645)
        r = self.client.post(f"{self.base}/locations/", {"name": "  TAIPEI-101 ", "latitude": "25.0345", "longitude": "121.5649"}, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.data["error"]["code"], "duplicate_place")
        self.assertEqual(r.data["error"]["details"]["existing"]["name"], "Taipei 101")
        # Same name far away is a different place (e.g. a chain branch).
        r = self.client.post(f"{self.base}/locations/", {"name": "Taipei 101", "latitude": "25.10", "longitude": "121.70"}, format="json")
        self.assertEqual(r.status_code, 201)
        # The member can insist.
        r = self.client.post(f"{self.base}/locations/", {"name": "Taipei 101", "allow_duplicate": True}, format="json")
        self.assertEqual(r.status_code, 201)

    def test_duplicate_by_provider_id(self):
        self.place("Din Tai Fung (Xinyi)", external_place_id="geo:abc")
        r = self.client.post(f"{self.base}/locations/", {"name": "Din Tai Fung", "external_place_id": "geo:abc"}, format="json")
        self.assertEqual(r.status_code, 409)

    def test_restaurant_duplicates_are_caught_too(self):
        self.place("Raohe Night Market")
        r = self.client.post(f"{self.base}/restaurants/", {"name": "Raohe night market"}, format="json")
        self.assertEqual(r.status_code, 409)

    def test_keen_toggles_and_is_per_member(self):
        loc = self.place("Elephant Mountain")
        r = self.client.post(f"{self.base}/locations/{loc.id}/keen/")
        self.assertEqual((r.data["keen_count"], r.data["i_am_keen"]), (1, True))
        self.client.force_authenticate(self.bob)
        r = self.client.post(f"{self.base}/locations/{loc.id}/keen/")
        self.assertEqual((r.data["keen_count"], r.data["i_am_keen"]), (2, True))
        r = self.client.post(f"{self.base}/locations/{loc.id}/keen/")
        self.assertEqual((r.data["keen_count"], r.data["i_am_keen"]), (1, False))
        self.assertEqual([u["name"] for u in r.data["keen"]], ["Alice"])

    def test_restaurant_keen_is_the_food_up_vote(self):
        loc = self.place("Raohe Night Market")
        rest = Restaurant.objects.create(location=loc)
        RestaurantVote.objects.create(restaurant=rest, user=self.bob, value=-1)
        self.client.post(f"{self.base}/locations/{loc.id}/keen/")
        self.assertEqual(RestaurantVote.objects.get(restaurant=rest, user=self.alice).value, 1)
        board = self.client.get(f"{self.base}/board/").data
        row = next(p for p in board["places"] if p["id"] == loc.id)
        self.assertEqual(row["keen_count"], 1)  # Bob's down-vote isn't "keen"
        self.assertEqual(board["members"], 2)

    def test_comments_notify_the_suggester_and_respect_authorship(self):
        loc = self.place("Beitou hot springs", by=self.bob)
        r = self.client.post(f"{self.base}/locations/{loc.id}/comments/", {"body": "  Open late on Saturdays?  "}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["body"], "Open late on Saturdays?")
        self.assertTrue(Notification.objects.filter(user=self.bob, title__contains="commented on Beitou").exists())
        self.assertEqual(self.client.post(f"{self.base}/locations/{loc.id}/comments/", {"body": "   "}, format="json").status_code, 400)
        cid = r.data["id"]
        self.client.force_authenticate(self.bob)  # Bob is a member, not the author or an admin
        self.assertEqual(self.client.delete(f"{self.base}/locations/{loc.id}/comments/{cid}/").status_code, 403)
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.delete(f"{self.base}/locations/{loc.id}/comments/{cid}/").status_code, 204)
        self.assertFalse(PlaceComment.objects.exists())

    def test_board_shows_counts_and_outsiders_get_404(self):
        loc = self.place("Jiufen")
        PlaceComment.objects.create(location=loc, author=self.bob, body="Go early")
        row = self.client.get(f"{self.base}/board/").data["places"][0]
        self.assertEqual((row["name"], row["comment_count"], row["keen_count"]), ("Jiufen", 1, 0))
        self.client.force_authenticate(self.carol)
        self.assertEqual(self.client.get(f"{self.base}/board/").status_code, 404)
        self.assertEqual(self.client.post(f"{self.base}/locations/{loc.id}/keen/").status_code, 404)
        self.assertEqual(self.client.get(f"{self.base}/locations/{loc.id}/comments/").status_code, 404)
