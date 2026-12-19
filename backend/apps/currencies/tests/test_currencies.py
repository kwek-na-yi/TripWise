from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.currencies.services import resolve_rate


class CurrencyConversionTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="c@example.com", password="Wander!ng2026")
        self.client.force_authenticate(self.user)

    def test_currencies_seeded(self):
        res = self.client.get("/api/currencies/")
        self.assertEqual(res.status_code, 200)
        codes = {c["code"] for c in res.data}
        self.assertTrue({"SGD", "TWD", "USD"} <= codes)

    def test_sample_cross_rate(self):
        rate = resolve_rate("SGD", "TWD")
        self.assertTrue(rate.is_sample)
        self.assertEqual(rate.source, "SAMPLE")
        expected = Decimal("32.10") / Decimal("1.34")
        self.assertAlmostEqual(float(rate.rate), float(expected), places=6)

    def test_convert_endpoint_labels_sample(self):
        res = self.client.get("/api/currencies/convert/", {"from": "SGD", "to": "TWD", "amount": "100"})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["is_sample"])
        self.assertEqual(res.data["converted"], str((Decimal("100") * Decimal("32.10") / Decimal("1.34")).quantize(Decimal("0.01"))))
        self.assertIsNotNone(res.data["as_of"])

    def test_identity(self):
        res = self.client.get("/api/currencies/convert/", {"from": "SGD", "to": "SGD", "amount": "12.5"})
        self.assertEqual(res.data["converted"], "12.50")
        self.assertFalse(res.data["is_sample"])

    def test_invalid_input(self):
        self.assertEqual(self.client.get("/api/currencies/convert/", {"from": "XXX", "to": "SGD"}).status_code, 400)
        self.assertEqual(self.client.get("/api/currencies/convert/", {"from": "SGD", "to": "TWD", "amount": "abc"}).status_code, 400)
        self.assertEqual(self.client.get("/api/currencies/convert/", {"from": "SGD", "to": "TWD", "amount": "-1"}).status_code, 400)

    def test_manual_override_takes_precedence_and_is_per_user(self):
        res = self.client.post("/api/currencies/overrides/", {"base": "SGD", "quote": "TWD", "rate": "24"})
        self.assertEqual(res.status_code, 201, res.content)
        conv = self.client.get("/api/currencies/convert/", {"from": "TWD", "to": "SGD", "amount": "240"})
        self.assertEqual(conv.data["source"], "MANUAL")
        self.assertEqual(conv.data["converted"], "10.00")
        other = User.objects.create_user(email="d@example.com", password="Wander!ng2026")
        self.client.force_authenticate(other)
        self.assertEqual(self.client.get("/api/currencies/rate/", {"from": "SGD", "to": "TWD"}).data["source"], "SAMPLE")
        # Owner can delete; others cannot.
        override_id = res.data["id"]
        self.assertEqual(self.client.delete(f"/api/currencies/overrides/{override_id}/").status_code, 404)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.delete(f"/api/currencies/overrides/{override_id}/").status_code, 204)

    def test_requires_auth(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/currencies/").status_code, 401)


class BatchRatesTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="r@example.com", password="Wander!ng2026")
        self.client.force_authenticate(self.user)

    def test_batch_reference_rates(self):
        res = self.client.get("/api/currencies/rates/", {"to": "SGD", "from": "TWD,JPY,twd"})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["to"], "SGD")
        self.assertEqual(set(res.data["rates"]), {"TWD", "JPY"})
        twd = res.data["rates"]["TWD"]
        self.assertEqual(twd["source"], "SAMPLE")
        self.assertTrue(twd["is_sample"])
        self.assertIsNotNone(twd["as_of"])
        self.assertAlmostEqual(float(twd["rate"]), 1.34 / 32.10, places=5)

    def test_unknown_currency_is_null_not_invented(self):
        res = self.client.get("/api/currencies/rates/", {"to": "SGD", "from": "TWD,XYZ,12"})
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data["rates"]["XYZ"])
        self.assertIsNone(res.data["rates"]["12"])
        self.assertIsNotNone(res.data["rates"]["TWD"])

    def test_manual_override_applies_per_user(self):
        self.client.post("/api/currencies/overrides/", {"base": "TWD", "quote": "SGD", "rate": "0.05"})
        res = self.client.get("/api/currencies/rates/", {"to": "SGD", "from": "TWD"})
        self.assertEqual(res.data["rates"]["TWD"]["source"], "MANUAL")
        self.assertEqual(res.data["rates"]["TWD"]["rate"], "0.050000")

    def test_validation(self):
        self.assertEqual(self.client.get("/api/currencies/rates/", {"to": "SGD"}).status_code, 400)
        self.assertEqual(self.client.get("/api/currencies/rates/", {"to": "ZZZ", "from": "TWD"}).status_code, 400)
