import inspect

from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from apps.ai import interfaces as i
from apps.ai import registry
from apps.ai.models import AIMessage
from apps.core.testing import make_trip, make_user


class InterfaceTests(SimpleTestCase):
    def test_every_placeholder_refuses_instead_of_answering(self):
        for key, impl in registry.PROVIDERS["none"].items():
            svc = impl()
            self.assertFalse(svc.connected)
            for name in impl.__mro__[1].__abstractmethods__:
                params = [p for p in inspect.signature(getattr(svc, name)).parameters.values() if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)]
                with self.assertRaises(i.AIUnavailable, msg=f"{key}.{name}"):
                    getattr(svc, name)(*([None] * len(params)))

    def test_all_five_interfaces_registered(self):
        names = {c.interface.__name__ for c in registry.CAPABILITIES}
        self.assertEqual(names, {"ExpenseAIService", "FinancialInsightsAIService", "ItineraryAIService", "RestaurantAIService", "TravelAssistantService"})

    @override_settings(AI_PROVIDER="made-up")
    def test_unknown_provider_falls_back_to_none(self):
        self.assertEqual(registry.provider_name(), "none")
        self.assertFalse(registry.status()["connected"])


class AIApiTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        self.base = f"/api/trips/{self.trip.id}/ai"
        self.client.force_authenticate(self.alice)

    def test_status_reports_not_connected(self):
        res = self.client.get(f"{self.base}/status/")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["connected"])
        self.assertEqual(res.data["provider"], "none")
        self.assertEqual(len(res.data["services"]), 5)
        self.assertIn("not connected", res.data["message"])

    def test_message_is_stored_and_no_reply_is_generated(self):
        conv = self.client.post(f"{self.base}/conversations/", {}, format="json").data
        res = self.client.post(f"{self.base}/conversations/{conv['id']}/messages/", {"content": "How much have we spent on food?", "capability": "insights"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertIsNone(res.data["reply"])
        self.assertEqual(res.data["message"]["status"], "NOT_SENT")
        self.assertFalse(AIMessage.objects.filter(role="ASSISTANT").exists())
        detail = self.client.get(f"{self.base}/conversations/{conv['id']}/").data
        self.assertEqual(detail["title"], "How much have we spent on food?")
        self.assertEqual(len(detail["messages"]), 1)

    def test_validation(self):
        conv = self.client.post(f"{self.base}/conversations/", {}, format="json").data
        url = f"{self.base}/conversations/{conv['id']}/messages/"
        self.assertEqual(self.client.post(url, {"content": "  "}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"content": "x" * 4001}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"content": "hi", "capability": "nope"}, format="json").status_code, 400)

    def test_conversations_private_to_author(self):
        conv = self.client.post(f"{self.base}/conversations/", {"title": "Mine"}, format="json").data
        self.client.force_authenticate(self.bob)  # also a member, even an admin couldn't see it
        self.assertEqual(self.client.get(f"{self.base}/conversations/").data, [])
        self.assertEqual(self.client.get(f"{self.base}/conversations/{conv['id']}/").status_code, 404)
        self.assertEqual(self.client.post(f"{self.base}/conversations/{conv['id']}/messages/", {"content": "hi"}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(f"{self.base}/conversations/{conv['id']}/").status_code, 404)
        self.client.force_authenticate(make_user("out@example.com"))
        self.assertEqual(self.client.get(f"{self.base}/status/").status_code, 404)

    def test_rename_and_delete(self):
        conv = self.client.post(f"{self.base}/conversations/", {}, format="json").data
        self.assertEqual(self.client.patch(f"{self.base}/conversations/{conv['id']}/", {"title": "Budget"}, format="json").data["title"], "Budget")
        self.assertEqual(self.client.delete(f"{self.base}/conversations/{conv['id']}/").status_code, 204)

    def test_context_uses_backend_figures(self):
        self.client.post(f"/api/trips/{self.trip.id}/expenses/", {"description": "Dinner", "category": "FOOD", "status": "PAID", "amount": "1200", "currency": "TWD", "payer": self.alice.id, "split_method": "EQUAL", "splits": [{"user": self.alice.id}, {"user": self.bob.id}]}, format="json")
        ctx = self.client.get(f"{self.base}/context/").data
        # The context shown is exactly what the assistant is sent: group aggregates, no member identities.
        self.assertEqual(ctx["group_budget"]["actual"], "1200.00")
        self.assertEqual(ctx["trip"]["group_size"], 2)
        flat = str(ctx)
        for private in ("Alice", "Bob", "@example.com"):
            self.assertNotIn(private, flat)
