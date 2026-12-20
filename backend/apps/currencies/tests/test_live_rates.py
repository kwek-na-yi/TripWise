import io
import json
from decimal import Decimal
from unittest import mock

from django.core.cache import cache
from django.test import TestCase, override_settings

from apps.currencies import services
from apps.currencies.models import CurrencyRate
from apps.currencies.providers import OpenERAPIProvider

PAYLOAD = {"result": "success", "time_last_update_unix": 1797724800, "base_code": "USD", "rates": {"USD": 1, "SGD": 1.302157, "TWD": 33.12375, "XXX": "bad"}}


def fake_urlopen(req, timeout=None):
    return io.BytesIO(json.dumps(PAYLOAD).encode())


class LiveRateTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_provider_parses_rates_and_timestamp(self):
        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen):
            snap = OpenERAPIProvider().fetch("USD")
        self.assertFalse(snap.is_sample)
        self.assertEqual(snap.rates["TWD"], Decimal("33.12375"))
        self.assertNotIn("XXX", snap.rates)
        self.assertEqual(snap.as_of.year, 2026)

    @override_settings(EXCHANGE_RATE_PROVIDER="open-er-api", TESTING=False)
    def test_refreshes_once_then_uses_stored_live_rates(self):
        with mock.patch("urllib.request.urlopen", side_effect=fake_urlopen) as call:
            r = services.resolve_rate("SGD", "TWD")
            services.resolve_rate("TWD", "SGD")
        self.assertEqual(call.call_count, 1)  # stored rows are fresh for 12 hours
        self.assertEqual((r.source, r.is_sample), ("PROVIDER", False))
        self.assertAlmostEqual(float(r.rate), 33.12375 / 1.302157, places=4)
        self.assertTrue(CurrencyRate.objects.filter(provider="open-er-api").exists())

    @override_settings(EXCHANGE_RATE_PROVIDER="open-er-api", TESTING=False)
    def test_provider_down_is_retried_at_most_hourly_and_conversion_still_works(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("down")) as call:
            r = services.resolve_rate("SGD", "TWD")
            services.resolve_rate("SGD", "JPY")
        self.assertEqual(call.call_count, 1)
        self.assertTrue(r.is_sample)  # clearly flagged, never passed off as live
