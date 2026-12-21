"""Deterministic itinerary analysis and scheduling.

Pure functions over plain data so they are easy to test. Rules:

* Travel time between stops is **only** what a member entered. The engine never
  invents it; where it is missing it says so.
* Straight-line distance (haversine) is shown only as "as the crow flies", to
  hint at nearby clusters. It is never presented as a route or a travel time.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import time

NEARBY_KM = 1.0
PACKED_MINUTES = 10 * 60
PACKED_STOPS = 7
FREE_TIME_MIN = 90
DAY_MIN = 24 * 60
# A stop starts on its day or, after midnight, on the next calendar day (a 12:30 AM supper).
DAY_END_MIN = 2 * DAY_MIN
# It may then run on across several midnights (an overnight train, a two-night island stay).
MAX_DURATION_MIN = 3 * DAY_MIN


@dataclass
class StopIn:
    id: int
    title: str
    start: int | None  # minutes after this itinerary day's midnight; >= 1440 means the next calendar day
    duration: int
    travel: int | None  # minutes from previous stop, as entered
    locked: bool = False
    lat: float | None = None
    lng: float | None = None
    location_id: int | None = None
    kind: str = ""


# Check-ins and rest don't make a day busy; nor does the part of an activity after the next morning.
RESTFUL_KINDS = {"STAY", "REST"}
NEXT_MORNING_MIN = DAY_MIN + 6 * 60


def busy_minutes(s: StopIn) -> int:
    if s.kind in RESTFUL_KINDS:
        return 0
    if s.start is None:
        return s.duration
    return max(0, min(s.duration, NEXT_MORNING_MIN - s.start))


@dataclass
class Issue:
    level: str  # critical | warning | info
    code: str
    message: str
    stop_ids: list[int] = field(default_factory=list)

    def as_dict(self):
        return {"level": self.level, "code": self.code, "message": self.message, "stop_ids": self.stop_ids}


def to_min(t: time | None, next_day: bool = False) -> int | None:
    return None if t is None else t.hour * 60 + t.minute + (DAY_MIN if next_day else 0)


def from_min(m: int) -> tuple[time, bool]:
    """Minutes after the day's midnight -> (wall-clock time, starts on the next calendar day)."""
    m = max(0, min(m, DAY_END_MIN - 1))
    return time((m // 60) % 24, m % 60), m >= DAY_MIN


def fmt(m: int) -> str:
    """Minutes after the day's midnight as a friendly 12-hour time, e.g. "7:30 PM" or "2:00 AM (next day)"."""
    h = (m // 60) % 24
    return f"{h % 12 or 12}:{m % 60:02d} {'AM' if h < 12 else 'PM'}{' (next day)' if m >= DAY_MIN else ''}"


def hours_minutes(m: int) -> str:
    """A duration in words: "45 min", "10 h", "1 h 30 min" (never "10 h 0 min")."""
    h, mins = divmod(max(0, m), 60)
    if not h:
        return f"{mins} min"
    return f"{h} h" if not mins else f"{h} h {mins} min"


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


def _coords(s: StopIn):
    return (s.lat, s.lng) if s.lat is not None and s.lng is not None else None


def analyse_day(stops: list[StopIn]) -> dict:
    """Return per-stop timing info and day-level issues for stops in their order."""
    issues: list[Issue] = []
    per_stop: dict[int, dict] = {}
    prev: StopIn | None = None
    prev_end: int | None = None
    scheduled_minutes = 0
    free_blocks = []

    for idx, s in enumerate(stops):
        info = {"end": None, "straight_line_km": None, "travel_known": s.travel is not None or idx == 0}
        scheduled_minutes += busy_minutes(s) + ((s.travel or 0) if idx else 0)
        if prev is not None:
            a, b = _coords(prev), _coords(s)
            if a and b:
                info["straight_line_km"] = round(haversine_km(a, b), 2)
            if s.travel is None and not (prev.location_id and prev.location_id == s.location_id):
                issues.append(Issue("info", "travel_unknown", f"Travel time from “{prev.title}” to “{s.title}” isn't set, so timing checks assume 0 minutes.", [prev.id, s.id]))

        if s.start is not None:
            end = s.start + s.duration
            info["end"] = end
            if end - s.start > MAX_DURATION_MIN:
                issues.append(Issue("critical", "too_long", f"“{s.title}” lasts more than 3 days. Split it into separate activities.", [s.id]))
            elif (nights := (end - 1) // DAY_MIN - s.start // DAY_MIN) >= 2:
                issues.append(Issue("info", "multi_day", f"“{s.title}” runs across {nights} midnights, ending at {fmt(end % DAY_MIN)}.", [s.id]))
            elif nights == 1:
                issues.append(Issue("info", "overnight", f"“{s.title}” runs overnight and ends at {fmt(end % DAY_MIN)} the next day.", [s.id]))
            if prev_end is not None:
                arrive = prev_end + (s.travel or 0)
                if s.start < prev_end:
                    issues.append(Issue("critical", "overlap", f"“{s.title}” starts at {fmt(s.start)} but “{prev.title}” ends at {fmt(prev_end)}.", [prev.id, s.id]))
                elif s.start < arrive:
                    issues.append(Issue("critical", "impossible", f"Not enough time to reach “{s.title}” by {fmt(s.start)}: you'd arrive around {fmt(arrive)} with the {s.travel} min travel time entered.", [prev.id, s.id]))
                elif s.start - arrive >= FREE_TIME_MIN:
                    free_blocks.append({"after_stop": prev.id, "from": fmt(arrive), "to": fmt(s.start), "minutes": s.start - arrive})
            if prev is not None and prev.start is not None and s.start < prev.start:
                issues.append(Issue("warning", "out_of_order", f"“{s.title}” ({fmt(s.start)}) is listed after “{prev.title}” ({fmt(prev.start)}). Reorder or adjust the times.", [prev.id, s.id]))
            prev_end = end
        else:
            prev_end = None if prev_end is None else prev_end + (s.travel or 0) + s.duration
        per_stop[s.id] = info
        prev = s

    # Nearby clusters: connected components of stops within NEARBY_KM (straight line).
    located = [s for s in stops if _coords(s)]
    parent = {s.id: s.id for s in located}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for i, a in enumerate(located):
        for b in located[i + 1:]:
            if haversine_km(_coords(a), _coords(b)) <= NEARBY_KM:
                parent[find(a.id)] = find(b.id)
    groups: dict[int, list[int]] = {}
    for s in located:
        groups.setdefault(find(s.id), []).append(s.id)
    clusters = [ids for ids in groups.values() if len(ids) > 1]
    for ids in clusters:
        order = [s.id for s in stops]
        positions = sorted(order.index(i) for i in ids)
        if positions[-1] - positions[0] + 1 > len(ids):
            names = ", ".join(f"“{s.title}”" for s in stops if s.id in ids)
            issues.append(Issue("info", "split_cluster", f"{names} are within {NEARBY_KM:g} km of each other (straight line) but not visited back-to-back. Grouping them may save time.", ids))

    packed = scheduled_minutes > PACKED_MINUTES or len(stops) >= PACKED_STOPS
    if packed:
        issues.append(Issue("warning", "packed", f"Packed day: {len(stops)} {'stop' if len(stops) == 1 else 'stops'} and about {hours_minutes(scheduled_minutes)} of planned activity and entered travel.", [s.id for s in stops]))

    return {
        "stops": per_stop,
        "issues": [i.as_dict() for i in issues],
        "clusters": clusters,
        "free_time": free_blocks,
        "scheduled_minutes": scheduled_minutes,
        "packed": packed,
    }


def auto_schedule(stops: list[StopIn], day_start: int) -> tuple[dict[int, int], list[Issue]]:
    """Assign start times in list order, keeping locked stops fixed.

    Scheduling begins at the first stop's existing time when it has one,
    otherwise at the day's start time.

    Unlocked stops are placed back-to-back after the previous stop plus its
    entered travel time (0 when unknown, which is reported). A locked stop that
    can't be reached in time is reported, never moved.
    """
    # Respect a time the group already gave the first stop; otherwise use the day start.
    cursor = stops[0].start if stops and stops[0].start is not None else day_start
    result: dict[int, int] = {}
    issues: list[Issue] = []
    prev = None
    for idx, s in enumerate(stops):
        travel = (s.travel or 0) if idx else 0
        if idx and s.travel is None:
            issues.append(Issue("info", "travel_unknown", f"No travel time entered before “{s.title}”, so it was scheduled straight after the previous stop.", [s.id]))
        earliest = cursor + travel
        if s.locked and s.start is not None:
            if s.start < earliest:
                issues.append(Issue("critical", "locked_conflict", f"Locked stop “{s.title}” at {fmt(s.start)} can't be reached after “{prev.title if prev else ''}” (earliest {fmt(earliest)}).", [s.id]))
            start = s.start
        else:
            start = earliest
        if start >= DAY_END_MIN:
            issues.append(Issue("critical", "too_late", f"“{s.title}” would start after the end of the next day. Move it to another day or shorten the plan.", [s.id]))
        elif start + s.duration > DAY_MIN:
            issues.append(Issue("info", "overnight", f"“{s.title}” runs past midnight, ending at {fmt((start + s.duration) % DAY_MIN)} the next day.", [s.id]))
        result[s.id] = start
        cursor = max(cursor, start + s.duration)
        prev = s
    return result, issues
