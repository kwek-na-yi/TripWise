from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.notifications.models import Notification
from apps.notifications.services import deadline_reminders, notify


class NotificationApiTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        for i in range(3):
            notify([self.bob], "ANNOUNCEMENT", f"Note {i}", trip=self.trip, actor=self.alice)
        notify([self.alice], "ANNOUNCEMENT", "For Alice only", trip=self.trip)
        self.client.force_authenticate(self.bob)

    def test_list_count_and_isolation(self):
        res = self.client.get("/api/notifications/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([n["title"] for n in res.data["results"]], ["Note 2", "Note 1", "Note 0"])
        self.assertEqual(res.data["unread"], 3)
        self.assertEqual(res.data["results"][0]["trip"]["id"], self.trip.id)
        self.assertEqual(res.data["results"][0]["actor"]["name"], "Alice")
        self.assertEqual(self.client.get("/api/notifications/unread-count/").data["unread"], 3)

    def test_mark_read_and_unread(self):
        nid = self.client.get("/api/notifications/").data["results"][0]["id"]
        self.assertTrue(self.client.patch(f"/api/notifications/{nid}/", {"is_read": True}, format="json").data["is_read"])
        self.assertEqual(self.client.get("/api/notifications/unread-count/").data["unread"], 2)
        self.assertEqual(len(self.client.get("/api/notifications/", {"unread": 1}).data["results"]), 2)
        self.client.patch(f"/api/notifications/{nid}/", {"is_read": False}, format="json")
        self.assertEqual(self.client.get("/api/notifications/unread-count/").data["unread"], 3)

    def test_mark_all_read_scoped(self):
        other = make_trip(self.alice, self.bob, name="Other")
        notify([self.bob], "ANNOUNCEMENT", "Elsewhere", trip=other)
        res = self.client.post("/api/notifications/read-all/", {"trip": self.trip.id}, format="json")
        self.assertEqual(res.data["updated"], 3)
        self.assertEqual(res.data["unread"], 1)
        self.client.post("/api/notifications/read-all/", {}, format="json")
        self.assertEqual(self.client.get("/api/notifications/unread-count/").data["unread"], 0)
        # Alice's untouched
        self.assertTrue(Notification.objects.filter(user=self.alice, is_read=False).exists())

    def test_cannot_touch_others_notifications(self):
        alice_n = Notification.objects.get(user=self.alice)
        self.assertEqual(self.client.patch(f"/api/notifications/{alice_n.id}/", {"is_read": True}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/notifications/{alice_n.id}/").status_code, 404)

    def test_delete_and_pagination(self):
        for i in range(35):
            notify([self.bob], "ANNOUNCEMENT", f"Bulk {i}", trip=self.trip)
        page = self.client.get("/api/notifications/").data
        self.assertEqual(len(page["results"]), 30)
        self.assertTrue(page["has_more"])
        rest = self.client.get("/api/notifications/", {"before": page["results"][-1]["id"]}).data
        self.assertEqual(len(rest["results"]), 8)
        self.assertEqual(self.client.delete(f"/api/notifications/{rest['results'][0]['id']}/").status_code, 204)

    def test_requires_auth(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/notifications/").status_code, 401)


class DeadlineReminderTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.trip = make_trip(self.alice, self.bob)
        self.client.force_authenticate(self.alice)
        self.today = timezone.localdate()

    def expense(self, deadline, payer=None, status="PENDING"):
        payload = {
            "description": "Hotel deposit", "category": "ACCOMMODATION", "status": status, "amount": "5000", "currency": "TWD",
            "split_method": "EQUAL", "splits": [{"user": self.alice.id}, {"user": self.bob.id}], "payment_deadline": deadline.isoformat(),
        }
        if payer:
            payload["payer"] = payer.id
        res = self.client.post(f"/api/trips/{self.trip.id}/expenses/", payload, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data["id"]

    def test_due_soon_goes_to_payer_and_is_idempotent(self):
        eid = self.expense(self.today + timedelta(days=1), payer=self.bob)
        self.assertEqual(deadline_reminders(), 1)
        self.assertEqual(deadline_reminders(), 0)
        n = Notification.objects.get(kind="PAYMENT_DUE_SOON")
        self.assertEqual(n.user, self.bob)
        d = self.today + timedelta(days=1)
        # A fixed date, never "tomorrow": the notification is read on later days too.
        self.assertIn(f"{d:%a} {d.day} {d:%b}", n.title)
        self.assertNotIn("tomorrow", n.title)
        self.assertEqual(n.link, f"/trips/{self.trip.id}/expenses/transactions?expense={eid}")

    def test_overdue_and_moved_deadline_remind_again(self):
        eid = self.expense(self.today - timedelta(days=2), payer=self.alice)
        self.assertEqual(deadline_reminders(), 1)
        n = Notification.objects.get(kind="PAYMENT_OVERDUE")
        self.assertEqual(n.user, self.alice)
        d = self.today - timedelta(days=2)
        self.assertIn(f"deadline {d.day} {d:%b %Y}", n.body)
        # Moving the deadline is a new commitment, so it gets its own reminder.
        res = self.client.patch(f"/api/trips/{self.trip.id}/expenses/{eid}/", {"payment_deadline": (self.today + timedelta(days=1)).isoformat()}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(deadline_reminders(), 1)
        self.assertTrue(Notification.objects.filter(kind="PAYMENT_DUE_SOON", user=self.alice).exists())

    def test_paying_removes_the_overdue_reminder(self):
        eid = self.expense(self.today - timedelta(days=2), payer=self.alice)
        self.assertEqual(deadline_reminders(), 1)
        res = self.client.post(f"/api/trips/{self.trip.id}/expenses/{eid}/status/", {"status": "PAID"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(Notification.objects.filter(kind__in=["PAYMENT_OVERDUE", "PAYMENT_DUE_SOON"]).exists())
        self.assertEqual(deadline_reminders(), 0)  # and none comes back

    def test_editing_to_paid_moving_deadline_or_deleting_clears_reminders(self):
        eid = self.expense(self.today - timedelta(days=1), payer=self.alice)
        deadline_reminders()
        url = f"/api/trips/{self.trip.id}/expenses/{eid}/"
        # A new deadline: the old "overdue" is no longer true; a fresh reminder follows when due.
        self.client.patch(url, {"payment_deadline": (self.today + timedelta(days=1)).isoformat()}, format="json")
        self.assertFalse(Notification.objects.filter(kind="PAYMENT_OVERDUE").exists())
        deadline_reminders()
        self.assertTrue(Notification.objects.filter(kind="PAYMENT_DUE_SOON").exists())
        # Marked paid through the edit form.
        self.client.patch(url, {"status": "PAID"}, format="json")
        self.assertFalse(Notification.objects.filter(kind="PAYMENT_DUE_SOON").exists())
        # Deleting also removes them.
        other = self.expense(self.today - timedelta(days=1), payer=self.alice)
        deadline_reminders()
        self.assertTrue(Notification.objects.filter(dedupe_key__startswith=f"deadline:{other}:").exists())
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/expenses/{other}/").status_code, 204)
        self.assertFalse(Notification.objects.filter(dedupe_key__startswith=f"deadline:{other}:").exists())

    def test_old_stale_reminders_are_tidied_on_the_next_check(self):
        from apps.expenses.models import Expense

        eid = self.expense(self.today - timedelta(days=2), payer=self.alice)
        deadline_reminders()
        # Paid behind the services' back (as data from before this fix would be).
        Expense.objects.filter(pk=eid).update(status="PAID")
        self.assertTrue(Notification.objects.filter(kind="PAYMENT_OVERDUE").exists())
        self.client.get("/api/notifications/unread-count/")
        self.assertFalse(Notification.objects.filter(kind="PAYMENT_OVERDUE").exists())

    def test_far_paid_and_planned_skipped(self):
        self.expense(self.today + timedelta(days=10), payer=self.bob)
        self.expense(self.today - timedelta(days=1), payer=self.bob, status="PLANNED")
        self.assertEqual(deadline_reminders(), 0)

    def test_lazy_generation_on_unread_count_is_per_user(self):
        self.expense(self.today, payer=self.bob)
        self.client.get("/api/notifications/unread-count/")
        self.assertFalse(Notification.objects.filter(kind="PAYMENT_DUE_SOON").exists())  # Alice isn't responsible
        self.client.force_authenticate(self.bob)
        self.client.get("/api/notifications/unread-count/")
        self.assertTrue(Notification.objects.filter(user=self.bob, kind="PAYMENT_DUE_SOON", title__contains=f"{self.today:%a} {self.today.day} {self.today:%b}").exists())

    def test_command(self):
        self.expense(self.today + timedelta(days=2), payer=self.alice)
        out = StringIO()
        call_command("send_deadline_reminders", stdout=out)
        self.assertIn("Created 1 reminder", out.getvalue())
        self.assertTrue(Notification.objects.filter(user=self.alice, kind="PAYMENT_DUE_SOON").exists())
