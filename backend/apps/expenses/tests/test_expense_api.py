import shutil
import tempfile
from datetime import timedelta
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.signals import request_finished
from django.db import close_old_connections
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.expenses.models import Expense, VendorPayment
from apps.notifications.models import Notification

TMP_MEDIA = tempfile.mkdtemp()
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


@override_settings(MEDIA_ROOT=TMP_MEDIA)
class ExpenseApiTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP_MEDIA, ignore_errors=True)

    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.carol = make_user("carol@example.com", "Carol")
        self.outsider = make_user("out@example.com", "Out")
        self.trip = make_trip(self.alice, self.bob, self.carol, base="TWD")
        self.url = f"/api/trips/{self.trip.id}/expenses/"
        self.client.force_authenticate(self.alice)

    def create(self, **overrides):
        payload = {
            "description": "Hotpot dinner", "category": "FOOD", "status": "PAID", "amount": "3000", "currency": "TWD",
            "payer": self.alice.id, "split_method": "EQUAL",
            "splits": [{"user": self.alice.id}, {"user": self.bob.id}, {"user": self.carol.id}],
        }
        payload.update(overrides)
        return self.client.post(self.url, payload, format="json")

    def test_equal_split_creation(self):
        res = self.create()
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["base_amount"], "3000.00")
        self.assertEqual(res.data["rate_source"], "IDENTITY")
        self.assertEqual([s["share_amount"] for s in res.data["splits"]], ["1000.00"] * 3)
        self.assertEqual(res.data["created_by"]["id"], self.alice.id)
        self.assertEqual(res.data["payer"]["id"], self.alice.id)
        self.assertTrue(VendorPayment.objects.filter(expense_id=res.data["id"], reversed=False).exists())
        # participants are notified (not the creator)
        self.assertTrue(Notification.objects.filter(user=self.bob, kind="EXPENSE_ASSIGNED").exists())
        self.assertFalse(Notification.objects.filter(user=self.alice).exists())

    def test_creator_distinct_from_payer(self):
        res = self.create(payer=self.bob.id)
        self.assertEqual(res.data["created_by"]["id"], self.alice.id)
        self.assertEqual(res.data["payer"]["id"], self.bob.id)

    def test_fixed_split_must_reconcile(self):
        res = self.create(split_method="FIXED", splits=[{"user": self.alice.id, "amount": "2000"}, {"user": self.bob.id, "amount": "999"}])
        self.assertEqual(res.status_code, 400)
        self.assertIn("splits", res.data["error"]["details"])
        ok = self.create(split_method="FIXED", splits=[{"user": self.alice.id, "amount": "2000"}, {"user": self.bob.id, "amount": "1000"}])
        self.assertEqual(ok.status_code, 201, ok.content)

    def test_percentage_split(self):
        res = self.create(amount="1001", split_method="PERCENTAGE", splits=[{"user": self.alice.id, "percentage": "50"}, {"user": self.bob.id, "percentage": "25"}, {"user": self.carol.id, "percentage": "25"}])
        self.assertEqual(res.status_code, 201, res.content)
        amounts = [Decimal(s["share_amount"]) for s in res.data["splits"]]
        self.assertEqual(sum(amounts), Decimal("1001.00"))
        bad = self.create(split_method="PERCENTAGE", splits=[{"user": self.alice.id, "percentage": "60"}, {"user": self.bob.id, "percentage": "30"}])
        self.assertEqual(bad.status_code, 400)

    def test_foreign_currency_converted_with_stored_rate(self):
        res = self.create(amount="100", currency="SGD")
        self.assertEqual(res.status_code, 201, res.content)
        rate = Decimal(res.data["exchange_rate"])
        self.assertEqual(res.data["rate_source"], "SAMPLE")
        self.assertEqual(Decimal(res.data["base_amount"]), (Decimal("100") * rate).quantize(Decimal("0.01")))
        base_shares = sum(Decimal(s["base_share_amount"]) for s in res.data["splits"])
        self.assertEqual(base_shares, Decimal(res.data["base_amount"]))
        # The sample rate's own timestamp is stored with the expense.
        self.assertTrue(res.data["rate_as_of"].startswith("2026-01-01"))

    def test_same_currency_has_identity_rate_without_timestamp(self):
        res = self.create(amount="100", currency="TWD")
        self.assertEqual(res.data["rate_source"], "IDENTITY")
        self.assertIsNone(res.data["rate_as_of"])

    def test_home_currency_rate_is_recorded_and_never_recalculated(self):
        from datetime import datetime, timezone as tz

        from apps.currencies.models import CurrencyRate

        res = self.create(amount="1200", currency="TWD")
        self.assertEqual(res.data["home_currency"], "SGD")
        self.assertEqual(res.data["home_rate_source"], "SAMPLE")
        old_rate = res.data["home_rate"]
        self.assertAlmostEqual(float(old_rate), 1.34 / 32.10, places=6)
        # A newer live rate appears later...
        CurrencyRate.objects.create(base_id="TWD", quote_id="SGD", rate="0.05", source=CurrencyRate.Source.PROVIDER, as_of=datetime(2026, 6, 1, tzinfo=tz.utc))
        upd = self.client.patch(f"{self.url}{res.data['id']}/", {"description": "Hotpot (edited)", "amount": "1500"}, format="json")
        self.assertEqual(upd.data["home_rate"], old_rate)  # ...but this expense keeps its own rate
        new = self.create(amount="1200", currency="TWD")
        self.assertEqual(new.data["home_rate"], "0.0500000000")
        self.assertEqual(new.data["home_rate_source"], "PROVIDER")

    def test_home_rate_for_sgd_expense_is_identity(self):
        res = self.create(amount="48", currency="SGD")
        self.assertEqual((res.data["home_rate"], res.data["home_rate_source"]), ("1.0000000000", "IDENTITY"))

    def test_manual_rate_and_historical_rate_preserved_on_edit(self):
        res = self.create(amount="100", currency="SGD", exchange_rate="24.000000")
        self.assertEqual(res.data["rate_source"], "MANUAL")
        self.assertEqual(res.data["base_amount"], "2400.00")
        eid = res.data["id"]
        # Changing an unrelated field never re-fetches today's rate.
        recorded_at = res.data["rate_as_of"]
        self.assertIsNotNone(recorded_at)
        upd = self.client.patch(f"{self.url}{eid}/", {"description": "Taxi to airport"}, format="json")
        self.assertEqual(upd.status_code, 200, upd.content)
        self.assertEqual(upd.data["exchange_rate"], "24.0000000000")
        self.assertEqual(upd.data["rate_as_of"], recorded_at)
        # Changing the amount reuses the stored rate.
        upd = self.client.patch(f"{self.url}{eid}/", {"amount": "50"}, format="json")
        self.assertEqual(upd.data["base_amount"], "1200.00")
        self.assertEqual(sum(Decimal(s["share_amount"]) for s in upd.data["splits"]), Decimal("50.00"))

    def test_validation(self):
        self.assertEqual(self.create(amount="0").status_code, 400)
        self.assertEqual(self.create(amount="-5").status_code, 400)
        self.assertEqual(self.create(description="  ").status_code, 400)
        self.assertEqual(self.create(currency="ZZZ").status_code, 400)
        res = self.create(splits=[{"user": self.outsider.id}])
        self.assertEqual(res.status_code, 400)
        res = self.create(payer=self.outsider.id)
        self.assertEqual(res.status_code, 400)
        res = self.create(status="PAID", payer=None)
        self.assertEqual(res.status_code, 400)
        self.assertIn("payer", res.data["error"]["details"])

    def test_planned_without_payer_allowed(self):
        res = self.create(status="PLANNED", payer=None)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["effective_status"], "PLANNED")

    def test_lifecycle_and_overdue(self):
        res = self.create(status="PENDING", payment_deadline=str(timezone.localdate() - timedelta(days=1)))
        self.assertEqual(res.data["effective_status"], "OVERDUE")
        eid = res.data["id"]
        overdue = self.client.get(self.url, {"status": "OVERDUE"})
        self.assertEqual(len(overdue.data), 1)
        self.assertFalse(VendorPayment.objects.filter(expense_id=eid, reversed=False).exists())
        paid = self.client.post(f"{self.url}{eid}/status/", {"status": "PAID", "payment_method": "CARD"}, format="json")
        self.assertEqual(paid.status_code, 200)
        self.assertEqual(paid.data["effective_status"], "PAID")
        self.assertIsNotNone(paid.data["paid_at"])
        self.assertTrue(VendorPayment.objects.filter(expense_id=eid, reversed=False).exists())
        back = self.client.post(f"{self.url}{eid}/status/", {"status": "PLANNED"}, format="json")
        self.assertEqual(back.data["status"], "PLANNED")
        self.assertFalse(VendorPayment.objects.filter(expense_id=eid, reversed=False).exists())

    def test_permissions(self):
        eid = self.create().data["id"]
        # A plain member who is neither creator nor payer cannot edit.
        self.client.force_authenticate(self.carol)
        self.assertEqual(self.client.get(f"{self.url}{eid}/").status_code, 200)
        self.assertEqual(self.client.patch(f"{self.url}{eid}/", {"description": "x"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{self.url}{eid}/").status_code, 403)
        # Outsiders cannot even see it.
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(f"{self.url}{eid}/").status_code, 404)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        # The creator can delete.
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.delete(f"{self.url}{eid}/").status_code, 204)

    def test_receipt_upload_download_and_validation(self):
        good = SimpleUploadedFile("r.png", PNG, content_type="image/png")
        res = self.client.post(self.url, {
            "description": "Museum", "category": "ATTRACTIONS", "status": "PAID", "amount": "600", "currency": "TWD",
            "payer": self.alice.id, "split_method": "EQUAL", "splits": f'[{{"user": {self.alice.id}}}, {{"user": {self.bob.id}}}]', "receipt": good,
        }, format="multipart")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(res.data["has_receipt"])
        eid = res.data["id"]
        dl = self.client.get(f"{self.url}{eid}/receipt/", {"download": "1"})
        self.assertEqual(dl.status_code, 200)
        self.assertIn("attachment", dl["Content-Disposition"])
        # Release the file handle (Windows locks open files) without letting
        # request_finished close the test database connection.
        request_finished.disconnect(close_old_connections)
        try:
            dl.close()
        finally:
            request_finished.connect(close_old_connections)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(f"{self.url}{eid}/receipt/").status_code, 404)
        self.client.force_authenticate(self.alice)
        fake = SimpleUploadedFile("evil.png", b"MZ\x90\x00 not an image", content_type="image/png")
        bad = self.client.patch(f"{self.url}{eid}/", {"receipt": fake}, format="multipart")
        self.assertEqual(bad.status_code, 400)
        exe = SimpleUploadedFile("evil.exe", b"MZ", content_type="application/octet-stream")
        self.assertEqual(self.client.patch(f"{self.url}{eid}/", {"receipt": exe}, format="multipart").status_code, 400)
        self.assertEqual(self.client.delete(f"{self.url}{eid}/receipt/").status_code, 204)
        self.assertFalse(Expense.objects.get(pk=eid).receipt)

    def test_filters(self):
        self.create()
        self.create(description="Taxi", category="TRANSPORT", payer=self.bob.id, splits=[{"user": self.bob.id}])
        self.assertEqual(len(self.client.get(self.url, {"category": "TRANSPORT"}).data), 1)
        self.assertEqual(len(self.client.get(self.url, {"payer": self.bob.id}).data), 1)
        self.assertEqual(len(self.client.get(self.url, {"search": "hotpot"}).data), 1)
        self.assertEqual(len(self.client.get(self.url, {"mine": "1"}).data), 1)

    def test_spending_goals_admin_only(self):
        res = self.client.post(f"/api/trips/{self.trip.id}/spending-goals/", {"category": "FOOD", "amount": "15000"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/spending-goals/", {"category": "", "amount": "1"}, format="json").status_code, 403)
        self.assertEqual(len(self.client.get(f"/api/trips/{self.trip.id}/spending-goals/").data), 1)


class ParserTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob Tan")
        self.carol = make_user("carol@example.com", "Carol")
        self.trip = make_trip(self.alice, self.bob, self.carol, base="TWD")
        self.client.force_authenticate(self.alice)

    def parse(self, text):
        res = self.client.post(f"/api/trips/{self.trip.id}/expenses/parse/", {"text": text}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def test_full_sentence(self):
        data = self.parse("Dinner at Raohe night market NT$1,200 paid by Bob split with Carol")
        self.assertEqual(data["amount"], "1200.00")
        self.assertEqual(data["currency"], "TWD")
        self.assertEqual(data["category"], "FOOD")
        self.assertEqual(data["payer"], self.bob.id)
        self.assertIn(self.carol.id, data["participants"])
        self.assertTrue(data["description"].startswith("Dinner at Raohe"))
        self.assertEqual(data["parser"], "rule-based")

    def test_defaults(self):
        data = self.parse("taxi 350")
        self.assertEqual(data["category"], "TRANSPORT")
        self.assertEqual(data["currency"], "TWD")
        self.assertEqual(data["payer"], self.alice.id)
        self.assertEqual(len(data["participants"]), 3)
        self.assertTrue(data["notes"])

    def test_everyone_and_word_currency(self):
        data = self.parse("Hotel 120 sgd for everyone")
        self.assertEqual(data["currency"], "SGD")
        self.assertEqual(data["category"], "ACCOMMODATION")
        self.assertEqual(len(data["participants"]), 3)
