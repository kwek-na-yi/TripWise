"""Pure split calculations (no database access).

All results reconcile *exactly* with the expense total:

* EQUAL       – total / n, remainder cents distributed deterministically.
* FIXED       – explicit amounts that must sum exactly to the total.
* PERCENTAGE  – percentages that must sum exactly to 100; amounts allocated
                with the largest-remainder method.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from apps.core.money import HUNDRED, ZERO, allocate, q, split_equal, to_decimal


class SplitError(ValueError):
    def __init__(self, message: str, field: str = "splits"):
        super().__init__(message)
        self.field = field


@dataclass(frozen=True)
class Share:
    user_id: int
    amount: Decimal
    percentage: Decimal | None = None


def _dec(value, label: str) -> Decimal:
    try:
        d = to_decimal(value)
    except (InvalidOperation, ValueError, TypeError):
        raise SplitError(f"{label} must be a number.")
    if not d.is_finite():
        raise SplitError(f"{label} must be a number.")
    return d


def compute_shares(total, method: str, entries: list[dict]) -> list[Share]:
    """``entries`` is a list of ``{"user": id, "amount"?: x, "percentage"?: y}``."""
    total = q(total)
    if total <= 0:
        raise SplitError("Amount must be greater than zero.", "amount")
    if not entries:
        raise SplitError("Choose at least one participant.")
    user_ids = [int(e["user"]) for e in entries]
    if len(set(user_ids)) != len(user_ids):
        raise SplitError("Each participant can only appear once.")

    if method == "EQUAL":
        parts = split_equal(total, len(user_ids))
        return [Share(uid, amt) for uid, amt in zip(user_ids, parts)]

    if method == "FIXED":
        amounts = []
        for e in entries:
            if e.get("amount") in (None, ""):
                raise SplitError("Enter an amount for every participant.")
            amt = _dec(e["amount"], "Each amount")
            if amt < 0:
                raise SplitError("Amounts cannot be negative.")
            if amt != q(amt):
                raise SplitError("Amounts can have at most two decimal places.")
            amounts.append(q(amt))
        allocated = sum(amounts, ZERO)
        if allocated != total:
            diff = total - allocated
            raise SplitError(f"Fixed amounts add up to {allocated} but the expense is {total} ({'short by' if diff > 0 else 'over by'} {abs(diff)}).")
        return [Share(uid, amt) for uid, amt in zip(user_ids, amounts)]

    if method == "PERCENTAGE":
        pcts = []
        for e in entries:
            if e.get("percentage") in (None, ""):
                raise SplitError("Enter a percentage for every participant.")
            p = _dec(e["percentage"], "Each percentage")
            if p < 0 or p > HUNDRED:
                raise SplitError("Percentages must be between 0 and 100.")
            if p != p.quantize(Decimal("0.001")):
                raise SplitError("Percentages can have at most three decimal places.")
            pcts.append(p)
        pct_total = sum(pcts, Decimal(0))
        if pct_total != HUNDRED:
            raise SplitError(f"Percentages add up to {pct_total.normalize():f}% — they must total exactly 100%.")
        amounts = allocate(total, pcts)
        return [Share(uid, amt, p) for uid, amt, p in zip(user_ids, amounts, pcts)]

    raise SplitError(f"Unknown split method '{method}'.", "split_method")


def base_shares(base_total, shares: list[Share]) -> list[Decimal]:
    """Allocate the base-currency total proportionally to the original shares."""
    weights = [s.amount for s in shares]
    if sum(weights, ZERO) == 0:  # pragma: no cover - guarded by compute_shares
        return [ZERO for _ in shares]
    return allocate(base_total, weights)
