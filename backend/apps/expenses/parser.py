"""Deterministic, rule-based expense text parser (no AI).

Turns text such as ``"Dinner at Raohe 1,200 TWD paid by Alice split with Bob and Carol"``
into suggested form fields. The user always reviews the result before saving;
nothing is persisted here. This is the seam where a future
``ExpenseAIService`` can be plugged in (see ``apps.ai.services``).
"""

from __future__ import annotations

import re
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.utils import timezone

from .models import ExpenseCategory

SYMBOLS = {
    "NT$": "TWD", "S$": "SGD", "US$": "USD", "HK$": "HKD", "A$": "AUD", "NZ$": "NZD", "C$": "CAD",
    "RM": "MYR", "€": "EUR", "£": "GBP", "¥": "JPY", "₩": "KRW", "฿": "THB", "₱": "PHP", "₹": "INR", "$": None,
}
WORD_CURRENCIES = {
    "ntd": "TWD", "nt": "TWD", "twd": "TWD", "yuan": "CNY", "rmb": "CNY", "sgd": "SGD", "usd": "USD", "yen": "JPY",
    "jpy": "JPY", "won": "KRW", "krw": "KRW", "baht": "THB", "thb": "THB", "ringgit": "MYR", "myr": "MYR",
    "euro": "EUR", "euros": "EUR", "eur": "EUR", "gbp": "GBP", "pounds": "GBP", "hkd": "HKD", "aud": "AUD",
}

CATEGORY_KEYWORDS: list[tuple[str, list[str]]] = [
    (ExpenseCategory.FLIGHTS, ["flight", "airline", "airfare", "plane"]),
    (ExpenseCategory.ACCOMMODATION, ["hotel", "hostel", "airbnb", "accommodation", "room", "stay", "lodging", "resort"]),
    (ExpenseCategory.TRANSPORT, ["taxi", "uber", "grab", "mrt", "metro", "train", "hsr", "bus", "easycard", "ferry", "fuel", "petrol", "parking", "transport", "scooter"]),
    (ExpenseCategory.TICKETS, ["ticket", "tickets", "booking", "pass", "admission", "klook", "kkday"]),
    (ExpenseCategory.FOOD, ["dinner", "lunch", "breakfast", "brunch", "food", "snack", "snacks", "coffee", "cafe", "drinks", "bubble tea", "boba", "restaurant", "meal", "night market", "dessert", "beer"]),
    (ExpenseCategory.ATTRACTIONS, ["museum", "temple", "tour", "attraction", "park", "zoo", "observatory", "taipei 101", "gondola"]),
    (ExpenseCategory.ENTERTAINMENT, ["karaoke", "ktv", "movie", "cinema", "concert", "bar", "club", "show", "spa", "massage"]),
    (ExpenseCategory.SHOPPING, ["shopping", "souvenir", "souvenirs", "gift", "clothes", "mall", "pharmacy", "7-eleven", "familymart"]),
]

AMOUNT_RE = re.compile(
    r"(?P<sym>NT\$|S\$|US\$|HK\$|A\$|NZ\$|C\$|RM|€|£|¥|₩|฿|₱|₹|\$)?\s?(?P<num>\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s?(?P<word>[A-Za-z]{2,7})?",
)


def _find_amount(text: str):
    best = None
    for m in AMOUNT_RE.finditer(text):
        sym, num, word = m.group("sym"), m.group("num"), (m.group("word") or "").lower()
        currency = None
        if sym:
            currency = SYMBOLS.get(sym)
        if word in WORD_CURRENCIES:
            currency = WORD_CURRENCIES[word]
        try:
            value = Decimal(num.replace(",", ""))
        except InvalidOperation:
            continue
        score = (2 if sym or word in WORD_CURRENCIES else 0) + (1 if value >= 1 else 0)
        if best is None or score > best[0]:
            best = (score, value, currency, m.span())
    return best


def _match_members(fragment: str, members) -> list:
    found = []
    lowered = fragment.lower()
    for user in members:
        candidates = {user.name.lower(), user.name.split()[0].lower(), user.email.split("@")[0].lower()}
        if any(re.search(rf"\b{re.escape(c)}\b", lowered) for c in candidates if c):
            found.append(user)
    return found


def parse_expense_text(text: str, members, default_currency: str, actor) -> dict:
    original = text.strip()
    lowered = original.lower()
    notes: list[str] = []
    result: dict = {"description": None, "amount": None, "currency": default_currency, "category": ExpenseCategory.OTHER,
                    "payer": None, "participants": [], "split_method": "EQUAL", "expense_date": None}

    amount = _find_amount(original)
    if amount:
        _, value, currency, span = amount
        result["amount"] = str(value.quantize(Decimal("0.01")))
        if currency:
            result["currency"] = currency
        else:
            notes.append(f"No currency found — assumed {default_currency}.")
    else:
        notes.append("Couldn't find an amount.")

    for category, words in CATEGORY_KEYWORDS:
        if any(re.search(rf"\b{re.escape(w)}\b", lowered) for w in words):
            result["category"] = category
            break

    payer_match = re.search(r"\b(?:paid by|paid for by|by)\s+([a-z][\w.\-]*)", lowered)
    if re.search(r"\b(i|me) paid\b|\bpaid by me\b", lowered):
        result["payer"] = actor.id
    elif payer_match:
        payers = _match_members(payer_match.group(1), members)
        if payers:
            result["payer"] = payers[0].id
        else:
            notes.append(f"No trip member matches “{payer_match.group(1)}”.")

    if re.search(r"\b(everyone|everybody|all of us|the group|whole group|all)\b", lowered):
        result["participants"] = [u.id for u in members]
    else:
        split_match = re.search(r"\b(?:split (?:with|between|among)|shared with|for|with)\s+(.+)$", lowered)
        if split_match:
            people = _match_members(split_match.group(1), members)
            ids = [u.id for u in people]
            if re.search(r"\b(me|myself|and i)\b", split_match.group(1)) or "split with" in lowered:
                ids = list(dict.fromkeys([actor.id, *ids]))
            result["participants"] = ids
    if not result["participants"]:
        notes.append("No participants recognised — defaulting to everyone.")
        result["participants"] = [u.id for u in members]
    if result["payer"] is None:
        result["payer"] = actor.id
        notes.append("Payer not mentioned — set to you.")

    today = timezone.localdate()
    if "yesterday" in lowered:
        result["expense_date"] = str(today - timedelta(days=1))
    else:
        result["expense_date"] = str(today)

    desc = original
    if amount:
        s, e = amount[3]
        desc = (original[:s] + original[e:])
    desc = re.split(r"\b(?:paid by|paid for by|split with|split between|split among|shared with)\b", desc, flags=re.I)[0]
    desc = re.sub(r"\s{2,}", " ", desc).strip(" ,.-—")
    result["description"] = (desc[:1].upper() + desc[1:]) if desc else "Expense"
    result["notes"] = notes
    result["parser"] = "rule-based"
    return result
