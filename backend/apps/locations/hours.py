"""Read OpenStreetMap ``opening_hours`` values well enough to check a visit, and no further.

OSM's syntax is rich (https://wiki.openstreetmap.org/wiki/Key:opening_hours). This understands the
common forms: ``24/7``, weekday ranges and lists (``Mo-Fr``, ``Sa,Su``, ``Tu-Su``), one or more time
spans (``09:00-12:00,13:00-18:00``), spans past midnight (``18:00-02:00``) and ``off``/``closed``.
Later rules override earlier ones for the days they name, as in OSM.

Anything else (months, dates, public holidays, "sunrise", open-ended "10:00+", comments) makes the
answer *unknown* rather than a guess: callers then say the hours could not be verified.
"""

from __future__ import annotations

import re
from datetime import date

DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
DAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"]
_SPAN = re.compile(r"^([01]?\d|2[0-4]):([0-5]\d)-([01]?\d|2[0-4]):([0-5]\d)$")
_DAY_SEL = re.compile(r"^(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:,(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*$")

Window = tuple[int, int]  # minutes after midnight; the end may exceed 1440 for spans past midnight


def _days(selector: str) -> set[int]:
    out: set[int] = set()
    for part in selector.split(","):
        a, _, b = part.partition("-")
        i, j = DAYS.index(a), DAYS.index(b or a)
        k = i
        while True:
            out.add(k)
            if k == j:
                break
            k = (k + 1) % 7
    return out


def _spans(text: str) -> list[Window] | None:
    spans = []
    for part in text.split(","):
        m = _SPAN.match(part.strip())
        if not m:
            return None
        start = int(m.group(1)) * 60 + int(m.group(2))
        end = int(m.group(3)) * 60 + int(m.group(4))
        if end <= start:
            end += 24 * 60  # past midnight
        spans.append((start, end))
    return spans


def weekly(spec: str) -> dict[int, list[Window]] | None:
    """Opening windows per weekday (0 = Monday), or None when the value isn't understood."""
    spec = (spec or "").strip().rstrip(";")
    if not spec:
        return None
    if spec == "24/7":
        return {d: [(0, 24 * 60)] for d in range(7)}
    table: dict[int, list[Window]] = {}
    for rule in (r.strip() for r in spec.split(";")):
        if not rule:
            continue
        selector, _, rest = rule.partition(" ")
        if _DAY_SEL.match(selector):
            days, body = _days(selector), rest.strip()
        elif _SPAN.match(selector.split(",")[0]):
            days, body = set(range(7)), rule
        else:
            return None  # months, holidays, comments...
        if body.lower() in ("off", "closed"):
            spans: list[Window] | None = []
        else:
            spans = _spans(body)
        if spans is None:
            return None
        for d in days:
            table[d] = spans
    return table if table else None


def windows_on(spec: str, day: date) -> list[Window] | None:
    """Windows for one date (with yesterday's past-midnight spans), [] when closed, None when unknown."""
    table = weekly(spec)
    if table is None:
        return None
    wd = day.weekday()
    today = list(table.get(wd, []))
    # A span that started yesterday and runs past midnight still covers the early hours.
    for s, e in table.get((wd - 1) % 7, []):
        if e > 24 * 60:
            today.append((0, e - 24 * 60))
    return sorted(today)


def fmt(m: int) -> str:
    m %= 24 * 60
    h = m // 60
    return f"{h % 12 or 12}:{m % 60:02d} {'AM' if h < 12 else 'PM'}"


def check_visit(spec: str, day: date, start: int, end: int) -> dict:
    """Is a visit from ``start`` to ``end`` (minutes after midnight on ``day``) inside the opening hours?

    Returns ``{"status": "open" | "closed" | "conflict" | "unverified", "message": str, "today": str}``.
    """
    windows = windows_on(spec, day)
    if windows is None:
        return {"status": "unverified", "message": "", "today": ""}
    today = ", ".join(f"{fmt(s)}–{fmt(e)}" for s, e in windows if not (s == 0 and e == 24 * 60)) or ("open 24 hours" if windows else "")
    if not windows:
        return {"status": "closed", "message": f"Closed on {DAY_NAMES[day.weekday()]}, according to OpenStreetMap.", "today": "closed"}
    for s, e in windows:
        if s <= start and end <= e:
            return {"status": "open", "message": "", "today": today}
    # Partly inside a window: say which edge is the problem.
    for s, e in windows:
        if s <= start < e:
            return {"status": "conflict", "message": f"Closes at {fmt(e)}, before this visit would end at {fmt(end)}.", "today": today}
        if start < s < end:
            return {"status": "conflict", "message": f"Opens at {fmt(s)}, after this visit would start at {fmt(start)}.", "today": today}
    return {"status": "conflict", "message": f"Not open at {fmt(start)}. Hours that day: {today}.", "today": today}
