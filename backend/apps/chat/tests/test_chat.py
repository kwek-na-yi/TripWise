from asgiref.sync import async_to_sync
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from apps.chat.models import ChatMessage
from apps.core.testing import make_trip, make_user
from apps.notifications.models import Notification
from config.asgi import application


class ChatApiTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        self.url = f"/api/trips/{self.trip.id}/chat/messages/"

    def post(self, user, body, kind="MESSAGE"):
        self.client.force_authenticate(user)
        return self.client.post(self.url, {"body": body, "kind": kind}, format="json")

    def test_post_list_and_poll(self):
        self.assertEqual(self.post(self.alice, "Hello!").status_code, 201)
        m2 = self.post(self.bob, "Hi Alice").data
        self.client.force_authenticate(self.alice)
        data = self.client.get(self.url).data
        self.assertEqual([m["body"] for m in data["results"]], ["Hello!", "Hi Alice"])
        self.assertEqual(data["unread"], 1)
        polled = self.client.get(self.url, {"after": m2["id"]}).data
        self.assertEqual(polled["results"], [])
        read_url = f"/api/trips/{self.trip.id}/chat/read/"
        self.assertEqual(self.client.get(read_url).data["unread"], 1)  # the nav badge's lightweight check
        self.client.post(read_url, {"last_id": m2["id"]}, format="json")
        self.assertEqual(self.client.get(self.url).data["unread"], 0)
        self.assertEqual(self.client.get(read_url).data["unread"], 0)

    def test_history_pagination(self):
        ChatMessage.objects.bulk_create([ChatMessage(trip=self.trip, author=self.alice, body=f"m{i}") for i in range(60)])
        self.client.force_authenticate(self.bob)
        first = self.client.get(self.url).data
        self.assertEqual(len(first["results"]), 50)
        self.assertTrue(first["has_more"])
        older = self.client.get(self.url, {"before": first["results"][0]["id"]}).data
        self.assertEqual(len(older["results"]), 10)
        self.assertFalse(older["has_more"])
        self.assertEqual(older["results"][-1]["body"], "m9")

    def test_validation_edit_delete(self):
        self.assertEqual(self.post(self.alice, "   ").status_code, 400)
        self.assertEqual(self.post(self.alice, "x" * 4001).status_code, 400)
        m = self.post(self.alice, "Typo").data
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.patch(f"{self.url}{m['id']}/", {"body": "hack"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{self.url}{m['id']}/").status_code, 403)
        self.client.force_authenticate(self.alice)
        res = self.client.patch(f"{self.url}{m['id']}/", {"body": "Fixed"}, format="json")
        self.assertEqual(res.data["body"], "Fixed")
        self.assertIsNotNone(res.data["edited_at"])
        self.assertEqual(self.client.delete(f"{self.url}{m['id']}/").status_code, 204)
        msg = self.client.get(self.url).data["results"][0]
        self.assertTrue(msg["is_deleted"])
        self.assertEqual(msg["body"], "")

    def test_announcements_managers_only_and_notify(self):
        self.assertEqual(self.post(self.bob, "Listen up", "ANNOUNCEMENT").status_code, 403)
        self.assertEqual(self.post(self.alice, "Meet at 8am in the lobby", "ANNOUNCEMENT").status_code, 201)
        self.assertTrue(Notification.objects.filter(user=self.bob, kind="ANNOUNCEMENT").exists())
        self.assertFalse(Notification.objects.filter(user=self.alice, kind="ANNOUNCEMENT").exists())

    def test_outsider_blocked(self):
        self.client.force_authenticate(make_user("out@example.com"))
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.post(self.url, {"body": "hi"}, format="json").status_code, 404)


class ChatSocketTests(TransactionTestCase):
    serialized_rollback = True  # keep migration-seeded currencies between tests

    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.out = make_user("out@example.com", "Out")
        self.trip = make_trip(self.alice, self.bob)

    def communicator(self, origin=b"http://localhost:3000"):
        return WebsocketCommunicator(application, f"/ws/trips/{self.trip.id}/chat/", headers=[(b"origin", origin)])

    def test_socket_receives_messages_posted_via_api(self):
        async def run():
            comm = self.communicator()
            connected, _ = await comm.connect()
            self.assertTrue(connected)
            await comm.send_json_to({"type": "auth", "token": str(AccessToken.for_user(self.bob))})
            self.assertEqual((await comm.receive_json_from())["type"], "ready")

            def post():
                c = APIClient()
                c.force_authenticate(self.alice)
                return c.post(f"/api/trips/{self.trip.id}/chat/messages/", {"body": "Live!"}, format="json").status_code

            self.assertEqual(await database_sync_to_async(post)(), 201)
            event = await comm.receive_json_from(timeout=3)
            self.assertEqual(event["type"], "created")
            self.assertEqual(event["message"]["body"], "Live!")
            self.assertEqual(event["message"]["author"]["name"], "Alice")
            await comm.disconnect()

        async_to_sync(run)()

    def test_socket_rejects_outsider_and_bad_token(self):
        async def run():
            for token in (str(AccessToken.for_user(self.out)), "not-a-token"):
                comm = self.communicator()
                await comm.connect()
                await comm.send_json_to({"type": "auth", "token": token})
                self.assertEqual((await comm.receive_json_from())["type"], "error")
                out = await comm.receive_output()
                self.assertEqual(out["type"], "websocket.close")
                await comm.disconnect()

        async_to_sync(run)()

    def test_socket_rejects_foreign_origin(self):
        async def run():
            comm = self.communicator(origin=b"https://evil.example")
            connected, _ = await comm.connect()
            self.assertFalse(connected)

        async_to_sync(run)()
