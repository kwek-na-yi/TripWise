"""Decimal money helpers.

All monetary arithmetic in TripWise uses ``Decimal`` and is quantised to two
decimal places. Allocation uses the largest-remainder method so that the
allocated parts always reconcile exactly with the total.
"""

from __future__ import annotations

from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal
from typing import Sequence

CENT = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100")


def to_decimal(value) -> Decimal:
    if isinstance(value, Decimal):
        return value
    if value is None or value == "":
        return ZERO
    return Decimal(str(value))


def q(value) -> Decimal:
    """Quantise to cents using banker-safe half-up rounding."""
    return to_decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def allocate(total, weights: Sequence) -> list[Decimal]:
    """Split ``total`` into parts proportional to ``weights``.

    The result is quantised to cents and always sums exactly to ``total``.
    Remainder cents are given to the parts with the largest fractional
    remainders; ties go to the earliest part (deterministic).
    """
    total = q(total)
    weights = [to_decimal(w) for w in weights]
    if not weights:
        return []
    if any(w < 0 for w in weights):
        raise ValueError("Weights must be non-negative.")
    weight_sum = sum(weights, Decimal(0))
    if weight_sum == 0:
        raise ValueError("At least one weight must be positive.")

    sign = Decimal(1) if total >= 0 else Decimal(-1)
    abs_total_cents = int((abs(total) / CENT).to_integral_value())
    raw = [Decimal(abs_total_cents) * w / weight_sum for w in weights]
    floors = [int(r.to_integral_value(rounding=ROUND_DOWN)) for r in raw]
    remainder = abs_total_cents - sum(floors)
    order = sorted(range(len(raw)), key=lambda i: (-(raw[i] - floors[i]), i))
    for i in order[:remainder]:
        floors[i] += 1
    return [sign * Decimal(c) * CENT for c in floors]


def split_equal(total, count: int) -> list[Decimal]:
    if count <= 0:
        raise ValueError("Count must be positive.")
    return allocate(total, [1] * count)


def label(amount, currency: str) -> str:
    """Human-readable money for messages: "1,000.00 TWD" (grouped, two decimals)."""
    return f"{q(amount):,} {currency}"
