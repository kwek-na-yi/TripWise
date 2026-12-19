from decimal import Decimal

from django.test import SimpleTestCase

from apps.expenses.splitting import SplitError, base_shares, compute_shares

D = Decimal


class EqualSplitTests(SimpleTestCase):
    def test_even(self):
        shares = compute_shares(D("90.00"), "EQUAL", [{"user": 1}, {"user": 2}, {"user": 3}])
        self.assertEqual([s.amount for s in shares], [D("30.00")] * 3)

    def test_rounding_remainder_distributed_and_reconciles(self):
        shares = compute_shares(D("100.00"), "EQUAL", [{"user": 1}, {"user": 2}, {"user": 3}])
        self.assertEqual([s.amount for s in shares], [D("33.34"), D("33.33"), D("33.33")])
        self.assertEqual(sum(s.amount for s in shares), D("100.00"))

    def test_tiny_amount_many_people(self):
        shares = compute_shares(D("0.10"), "EQUAL", [{"user": i} for i in range(1, 8)])
        self.assertEqual(sum(s.amount for s in shares), D("0.10"))
        self.assertTrue(all(s.amount >= 0 for s in shares))

    def test_duplicate_participant_rejected(self):
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "EQUAL", [{"user": 1}, {"user": 1}])

    def test_no_participants_rejected(self):
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "EQUAL", [])


class FixedSplitTests(SimpleTestCase):
    def test_exact(self):
        shares = compute_shares(D("1000.00"), "FIXED", [{"user": 1, "amount": "600"}, {"user": 2, "amount": "400.00"}])
        self.assertEqual([s.amount for s in shares], [D("600.00"), D("400.00")])

    def test_must_reconcile(self):
        with self.assertRaises(SplitError) as ctx:
            compute_shares(D("1000.00"), "FIXED", [{"user": 1, "amount": "600"}, {"user": 2, "amount": "399.99"}])
        self.assertIn("short by 0.01", str(ctx.exception))
        with self.assertRaises(SplitError) as ctx:
            compute_shares(D("1000.00"), "FIXED", [{"user": 1, "amount": "600"}, {"user": 2, "amount": "500"}])
        self.assertIn("over by 100.00", str(ctx.exception))

    def test_rejects_negative_and_sub_cent(self):
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "FIXED", [{"user": 1, "amount": "-1"}, {"user": 2, "amount": "11"}])
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "FIXED", [{"user": 1, "amount": "5.005"}, {"user": 2, "amount": "4.995"}])

    def test_missing_amount(self):
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "FIXED", [{"user": 1, "amount": "10"}, {"user": 2}])


class PercentageSplitTests(SimpleTestCase):
    def test_thirds_reconcile(self):
        shares = compute_shares(D("100.00"), "PERCENTAGE", [{"user": 1, "percentage": "33.333"}, {"user": 2, "percentage": "33.333"}, {"user": 3, "percentage": "33.334"}])
        self.assertEqual(sum(s.amount for s in shares), D("100.00"))
        self.assertEqual(shares[2].percentage, D("33.334"))

    def test_uneven(self):
        shares = compute_shares(D("2500.00"), "PERCENTAGE", [{"user": 1, "percentage": "70"}, {"user": 2, "percentage": "30"}])
        self.assertEqual([s.amount for s in shares], [D("1750.00"), D("750.00")])

    def test_must_total_100(self):
        with self.assertRaises(SplitError) as ctx:
            compute_shares(D("10"), "PERCENTAGE", [{"user": 1, "percentage": "50"}, {"user": 2, "percentage": "49.9"}])
        self.assertIn("99.9%", str(ctx.exception))

    def test_range(self):
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "PERCENTAGE", [{"user": 1, "percentage": "150"}, {"user": 2, "percentage": "-50"}])


class BaseShareTests(SimpleTestCase):
    def test_base_shares_reconcile_with_converted_total(self):
        shares = compute_shares(D("1000.00"), "EQUAL", [{"user": 1}, {"user": 2}, {"user": 3}])
        bases = base_shares(D("41.75"), shares)
        self.assertEqual(sum(bases), D("41.75"))

    def test_unknown_method(self):
        with self.assertRaises(SplitError):
            compute_shares(D("10"), "MAGIC", [{"user": 1}])
