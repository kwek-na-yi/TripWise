"""Freely licensed photos of saved places, from Wikipedia and Wikimedia Commons.

A photo is attached only when all of these hold, so a card never shows the wrong place:

* the place has exact coordinates (approximate area centres are skipped);
* an English Wikipedia article lies within ``RADIUS_M`` of them (geosearch);
* that article's title matches the place's name (see ``names_match``);
* the image is the Wikidata item's "image" (P18, a representative photo of the subject), or else
  the article's lead image; drawings, logos, maps and flags are skipped;
* the image is hosted on Commons, i.e. freely licensed (local, non-free
  "fair use" files are rejected), and its author and licence are recorded for attribution.

No key or billing is involved. Every call goes through ``external.call`` (logged, daily cap)
and results are cached, so pages read stored fields and never trigger lookups by themselves.
"""

from __future__ import annotations

import difflib
import html
import re
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from . import external
from .models import SavedLocation

WIKI_API = "https://en.wikipedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
PROVIDER = "wikimedia"
RADIUS_M = 600
THUMB_WIDTH = 800
TIMEOUT = 8
CACHE_TTL = timedelta(days=30)
BATCH = 6

# Words that describe a visit rather than name a place ("Visit Taipei 101", "Elephant Mountain trailhead").
_FILLER = {"the", "a", "an", "of", "visit", "trip", "to", "at", "and", "&", "trailhead", "entrance", "restaurant", "cafe", "shop", "store"}


def daily_limit() -> int:
    return int(getattr(settings, "WIKIMEDIA_DAILY_LIMIT", 600))


def _tokens(name: str) -> list[str]:
    name = re.sub(r"\(.*?\)", " ", name.lower())
    return [t for t in re.findall(r"[a-z0-9]+", name) if t not in _FILLER]


def names_match(place: str, title: str) -> bool:
    """Same place? Exact or near-exact names, or one name's words all inside the other's (2+ words)."""
    a, b = _tokens(place), _tokens(title)
    if not a or not b:
        return False
    if a == b or difflib.SequenceMatcher(None, " ".join(a), " ".join(b)).ratio() >= 0.88:
        return True
    small, big = (set(a), set(b)) if len(set(a)) <= len(set(b)) else (set(b), set(a))
    return len(small) >= 2 and small <= big


_NOT_PHOTO = re.compile(r"(logo|map|flag|seal|coat[_ ]of[_ ]arms|emblem|diagram|locator|location|icon|symbol|sign\b|plan\b)", re.I)


def looks_like_photo(file_name: str) -> bool:
    """Photographs are JPEG (occasionally PNG/WebP); SVGs and logo/map files are not photos of the place."""
    if not re.search(r"\.(jpe?g|png|webp|tiff?)$", file_name, re.I):
        return False
    return not _NOT_PHOTO.search(file_name)


def _strip_html(value: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value or ""))).strip()


def _get(url: str, params: dict, kind: str, user=None) -> dict:
    key = external.cache_key(PROVIDER, kind, params)
    hit = external.cached(key)
    if hit is not None:
        return hit
    data = external.call(PROVIDER, kind, url, {**params, "format": "json", "formatversion": 2}, timeout=TIMEOUT, user=user, daily_limit=daily_limit())
    external.store(key, f"{PROVIDER}-{kind}", data, CACHE_TTL)
    return data


def find_photo(name: str, lat: float, lng: float, *, user=None) -> dict | None:
    """The freely licensed lead photo of the Wikipedia article for this place, or None."""
    geo = _get(WIKI_API, {"action": "query", "list": "geosearch", "gscoord": f"{lat:.5f}|{lng:.5f}", "gsradius": RADIUS_M, "gslimit": 30}, "geosearch", user)
    candidates = [g for g in geo.get("query", {}).get("geosearch", []) if names_match(name, g.get("title", ""))]
    if not candidates:
        return None
    best = min(candidates, key=lambda g: g.get("dist", RADIUS_M))
    pages = _get(WIKI_API, {"action": "query", "prop": "pageimages|info|pageprops", "piprop": "name", "pilicense": "free", "inprop": "url", "ppprop": "wikibase_item", "pageids": best["pageid"]}, "pageimage", user)
    page = next(iter(pages.get("query", {}).get("pages", [])), {})
    options = []
    item = page.get("pageprops", {}).get("wikibase_item")
    if item:
        claims = _get(WIKIDATA_API, {"action": "wbgetclaims", "entity": item, "property": "P18"}, "p18", user)
        for c in claims.get("claims", {}).get("P18", [])[:1]:
            value = c.get("mainsnak", {}).get("datavalue", {}).get("value")
            if isinstance(value, str):
                options.append(value.replace(" ", "_"))
    if page.get("pageimage"):
        options.append(page["pageimage"])
    file_name = next((f for f in options if looks_like_photo(f)), None)
    if not file_name:
        return None
    info = _get(COMMONS_API, {"action": "query", "titles": f"File:{file_name}", "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": THUMB_WIDTH}, "imageinfo", user)
    file_page = next(iter(info.get("query", {}).get("pages", [])), {})
    if file_page.get("missing") or not file_page.get("imageinfo"):
        return None  # not on Commons: a local, possibly non-free file
    ii = file_page["imageinfo"][0]
    meta = ii.get("extmetadata", {})
    license_name = _strip_html(meta.get("LicenseShortName", {}).get("value", ""))
    if not license_name:
        return None
    return {
        "photo_url": ii.get("thumburl") or ii.get("url", ""),
        "photo_credit": _strip_html(meta.get("Artist", {}).get("value", ""))[:300] or "Unknown author",
        "photo_license": license_name[:80],
        "photo_license_url": meta.get("LicenseUrl", {}).get("value", "")[:400],
        "photo_source_url": ii.get("descriptionurl", "")[:600],
        "reference_url": page.get("fullurl", "")[:600],
    }


EMPTY = {"photo_url": "", "photo_credit": "", "photo_license": "", "photo_license_url": "", "photo_source_url": "", "reference_url": ""}


def pending(trip):
    return SavedLocation.objects.filter(trip=trip, photo_checked_at__isnull=True, latitude__isnull=False, approximate=False)


def refresh(trip, *, user=None, limit: int = BATCH) -> dict:
    """Look up photos for up to ``limit`` places not checked yet. Stops quietly if the provider fails."""
    done = found = 0
    for loc in pending(trip).order_by("id")[:limit]:
        try:
            result = find_photo(loc.name, float(loc.latitude), float(loc.longitude), user=user)
        except external.ProviderError:
            break
        fields = result or EMPTY
        for k, v in fields.items():
            setattr(loc, k, v)
        loc.photo_checked_at = timezone.now()
        loc.save(update_fields=[*fields, "photo_checked_at", "updated_at"])
        done += 1
        found += bool(result)
    return {"checked": done, "found": found, "remaining": pending(trip).count()}


def reset(loc: SavedLocation) -> dict:
    """Fields to clear when a place's name or position changes, so it is looked up again."""
    return {**EMPTY, "photo_checked_at": None}
