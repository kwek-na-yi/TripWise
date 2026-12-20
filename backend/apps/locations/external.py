"""Shared plumbing for keyed/keyless map and weather providers.

* ``fetch_json`` is the only function that touches the network, so tests replace it.
* Responses are cached in ``ProviderCache``; every outbound call is logged in ``ProviderCall``
  (provider, kind, status) for daily limits. Keys and full URLs are never stored or logged.
"""

from __future__ import annotations

import hashlib
import json
import logging
import socket
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta

from django.db.models import Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException

from .models import ProviderCache, ProviderCall

logger = logging.getLogger(__name__)


class ProviderError(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "The map service isn't available right now. You can still pin places on the map."
    default_code = "provider_unavailable"


class ProviderLimit(ProviderError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    default_detail = "Today's map search and routing allowance has been used. You can still pin places on the map."
    default_code = "provider_limit"


def user_agent() -> str:
    """Some providers (Wikimedia) throttle anonymous-looking clients; identify the app properly."""
    from django.conf import settings

    return getattr(settings, "PROVIDER_USER_AGENT", "") or "TripWise/1.0 (group travel planning web app)"


def fetch_json(url: str, params: dict, timeout: int) -> dict:
    """GET a JSON document. Separate so tests can replace it."""
    full = f"{url}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(full, headers={"Accept": "application/json", "User-Agent": user_agent()})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https hosts
        return json.load(resp)


def cache_key(*parts) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()


def cached(key: str):
    hit = ProviderCache.objects.filter(key=key, expires_at__gt=timezone.now()).first()
    return hit.payload if hit else None


def store(key: str, kind: str, payload, ttl: timedelta) -> None:
    ProviderCache.objects.update_or_create(key=key, defaults={"kind": kind, "payload": payload, "expires_at": timezone.now() + ttl})


def credits_today(provider: str) -> int:
    """Provider credits used in the last 24 hours (a search is 1; a Geoapify route is waypoints - 1)."""
    total = ProviderCall.objects.filter(provider=provider, created_at__gte=timezone.now() - timedelta(days=1)).aggregate(n=Sum("credits"))["n"]
    return total or 0


def charge(provider: str, kind: str, credits: int, *, user=None) -> None:
    """Record extra credits a provider charges after the fact (e.g. very long routes)."""
    if credits > 0:
        ProviderCall.objects.create(provider=provider, kind=kind, credits=credits, ok=True, user=user)


def call(provider: str, kind: str, url: str, params: dict, *, timeout: int, user=None, daily_limit: int | None = None, credits: int = 1) -> dict:
    """Make one logged call, translating failures into friendly API errors.

    ``daily_limit`` is in provider credits; a call that would take today's total past it is refused.
    Failed calls are counted too, as providers may still charge them.
    """
    if daily_limit is not None and credits_today(provider) + credits > daily_limit:
        raise ProviderLimit()
    try:
        data = fetch_json(url, params, timeout)
    except urllib.error.HTTPError as exc:
        ProviderCall.objects.create(provider=provider, kind=kind, ok=False, status_code=exc.code, user=user, credits=credits)
        logger.warning("%s %s failed with HTTP %s", provider, kind, exc.code)
        if exc.code == 429:
            raise ProviderLimit("The map service is busy. Try again in a minute.") from None
        if exc.code in (401, 403):
            raise ProviderError("The map service rejected the server's key. Ask the trip admin to check GEOAPIFY_API_KEY.", "provider_key_rejected") from None
        raise ProviderError() from None
    except (urllib.error.URLError, socket.timeout, TimeoutError, ValueError):
        ProviderCall.objects.create(provider=provider, kind=kind, ok=False, user=user, credits=credits)
        logger.warning("%s %s failed (network or invalid response)", provider, kind)
        raise ProviderError() from None
    ProviderCall.objects.create(provider=provider, kind=kind, ok=True, status_code=200, user=user, credits=credits)
    return data
