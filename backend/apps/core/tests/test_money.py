from decimal import Decimal

from django.test import SimpleTestCase

from apps.core.money import allocate, q, split_equal


class MoneyTests(SimpleTestCase):
    def test_quantise_half_up(self):
        self.assertEqual(q("1.005"), Decimal("1.01"))
        self.assertEqual(q("2.344"), Decimal("2.34"))

    def test_equal_split_reconciles(self):
        parts = split_equal(Decimal("100.00"), 3)
        self.assertEqual(parts, [Decimal("33.34"), Decimal("33.33"), Decimal("33.33")])
        self.assertEqual(sum(parts), Decimal("100.00"))

    def test_allocate_proportional(self):
        parts = allocate(Decimal("10.00"), [Decimal("33.33"), Decimal("33.33"), Decimal("33.34")])
        self.assertEqual(sum(parts), Decimal("10.00"))
        self.assertEqual(parts[2], Decimal("3.34"))

    def test_allocate_many_small_parts(self):
        parts = split_equal(Decimal("0.05"), 7)
        self.assertEqual(sum(parts), Decimal("0.05"))
        self.assertEqual(parts.count(Decimal("0.01")), 5)

    def test_allocate_rejects_zero_weights(self):
        with self.assertRaises(ValueError):
            allocate(Decimal("1"), [0, 0])
