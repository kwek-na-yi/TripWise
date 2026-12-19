"""The one place TripWise talks to Gemini.

Every feature goes through :func:`generate_json`, which:

* only runs when called from an explicit user action (no page-load or background calls);
* enforces TripWise's own usage limits before contacting Google (per user per day,
  global per minute and per day) and backs off after a provider rate limit;
* refuses a second identical request from the same user while one is in flight;
* serves a cached, already-validated answer for an identical request unless the user
  asked to regenerate;
* asks for structured JSON and returns the parsed object for the caller to validate;
* never switches model or enables billing, and never logs prompts or keys.
"""

from __future__ import annotations

import hashlib
import json
import logging
import socket
import time
import urllib.error
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException

from .models import AIResponseCache, AIUsage

logger = logging.getLogger(__name__)

API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"
RETRY_DELAY_SECONDS = 2


# --- Errors (all rendered through the standard error envelope) ----------------------


class AIError(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "ai_unavailable"
    default_detail = "AI assistance is unavailable right now. You can keep planning manually."
    usage_status = AIUsage.Status.ERROR


class AINotConfigured(AIError):
    default_code = "ai_not_connected"
    default_detail = "AI assistance isn't set up on this server. You can keep planning manually."


class AIRateLimited(AIError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    default_code = "ai_rate_limited"
    default_detail = "AI assistance is busy right now (free usage limit reached). Try again in a minute, or keep planning manually."
    usage_status = AIUsage.Status.RATE_LIMITED


class AIUsageLimit(AIError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    default_code = "ai_usage_limit"
    default_detail = "You've reached today's AI assistance limit. Everything else still works, and the limit resets tomorrow."
    usage_status = AIUsage.Status.BLOCKED


class AIBusy(AIError):
    status_code = status.HTTP_409_CONFLICT
    default_code = "ai_busy"
    default_detail = "TripWise is already working on your last request. Give it a moment."
    usage_status = AIUsage.Status.BLOCKED


class AIInvalidResponse(AIError):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_code = "ai_invalid_response"
    default_detail = "The AI returned something TripWise couldn't use. Try again or rephrase your request."
    usage_status = AIUsage.Status.INVALID


class AITimeout(AIError):
    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    default_code = "ai_timeout"
    default_detail = "The AI took too long to answer. Try again, or keep planning manually."


# --- Transport -----------------------------------------------------------------------


def is_configured() -> bool:
    return bool(settings.GEMINI_API_KEY) and settings.AI_PROVIDER == "gemini"


def _post(url: str, body: dict, timeout: int) -> dict:
    """POST JSON to Gemini. Separate so tests can replace it; the key travels in a header."""
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": settings.GEMINI_API_KEY},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https host
        return json.load(resp)


# --- Usage guard ---------------------------------------------------------------------


def _guard(user, feature: str) -> None:
    """Raise before contacting Google if any TripWise limit would be exceeded."""
    now = timezone.now()
    since_day = now - timedelta(days=1)
    calls = AIUsage.objects.exclude(status__in=[AIUsage.Status.CACHED, AIUsage.Status.BLOCKED])
    cooldown = now - timedelta(seconds=settings.AI_RATE_LIMIT_COOLDOWN_SECONDS)
    if AIUsage.objects.filter(status=AIUsage.Status.RATE_LIMITED, created_at__gte=cooldown).exists():
        raise AIRateLimited()
    if calls.filter(user=user, feature=feature, status=AIUsage.Status.PENDING, created_at__gte=now - timedelta(seconds=settings.GEMINI_TIMEOUT_SECONDS + 5)).exists():
        raise AIBusy()
    if _charged(user, since_day) >= settings.AI_USER_DAILY_LIMIT:
        raise AIUsageLimit()
    if calls.filter(created_at__gte=since_day).count() >= settings.AI_GLOBAL_DAILY_LIMIT:
        raise AIRateLimited("AI assistance has reached today's shared limit. Try again tomorrow, or keep planning manually.", "ai_rate_limited")
    if calls.filter(created_at__gte=now - timedelta(minutes=1)).count() >= settings.AI_GLOBAL_PER_MINUTE:
        raise AIRateLimited()


def cache_key(feature: str, *parts) -> str:
    raw = json.dumps([feature, settings.GEMINI_MODEL, *parts], sort_keys=True, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()


def cached(key: str):
    cutoff = timezone.now() - timedelta(hours=settings.AI_CACHE_HOURS)
    hit = AIResponseCache.objects.filter(key=key, created_at__gte=cutoff).first()
    return hit.payload if hit else None


def store(key: str, feature: str, payload) -> None:
    AIResponseCache.objects.update_or_create(key=key, defaults={"feature": feature, "payload": payload, "created_at": timezone.now()})


# --- Main entry point ----------------------------------------------------------------


def generate_json(*, feature: str, user, trip, system: str, prompt: str, schema: dict, validate, cache_parts=None, fresh: bool = False, temperature: float = 0.6, max_output_tokens: int = 4096):
    """Ask Gemini for JSON matching ``schema``; return ``validate(parsed)``.

    ``validate`` must raise :class:`AIInvalidResponse` (or ValueError) for unusable output.
    When ``cache_parts`` is given, an identical earlier answer is reused unless ``fresh``.
    """
    if not is_configured():
        raise AINotConfigured()

    key = cache_key(feature, cache_parts) if cache_parts is not None else None
    if key and not fresh:
        hit = cached(key)
        if hit is not None:
            AIUsage.objects.create(user=user, trip=trip, feature=feature, model=settings.GEMINI_MODEL, status=AIUsage.Status.CACHED)
            return hit

    with transaction.atomic():
        # Serialise limit checks per user so double-clicks can't both pass.
        type(user).objects.select_for_update().filter(pk=user.pk).first()
        try:
            _guard(user, feature)
        except AIError as exc:
            AIUsage.objects.create(user=user, trip=trip, feature=feature, model=settings.GEMINI_MODEL, status=exc.usage_status if exc.usage_status != AIUsage.Status.RATE_LIMITED else AIUsage.Status.BLOCKED, error_code=exc.default_code)
            raise
        usage = AIUsage.objects.create(user=user, trip=trip, feature=feature, model=settings.GEMINI_MODEL)

    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
            "responseSchema": schema,
            "maxOutputTokens": max_output_tokens,
        },
    }
    if settings.GEMINI_THINKING_BUDGET >= 0 and "2.5" in settings.GEMINI_MODEL:
        body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": settings.GEMINI_THINKING_BUDGET}

    started = time.monotonic()
    url = f"{API_ROOT}/{settings.GEMINI_MODEL}:generateContent"
    try:
        try:
            try:
                data = _post(url, body, settings.GEMINI_TIMEOUT_SECONDS)
            except urllib.error.HTTPError as exc:
                # Google's "overloaded" responses are usually momentary: one short retry, never for 429.
                if exc.code not in (500, 503):
                    raise
                logger.warning("Gemini HTTP %s, retrying once", exc.code)
                time.sleep(RETRY_DELAY_SECONDS)
                data = _post(url, body, settings.GEMINI_TIMEOUT_SECONDS)
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                raise AIRateLimited() from None
            if exc.code in (401, 403):
                logger.error("Gemini rejected the API key (HTTP %s)", exc.code)
                raise AINotConfigured("AI assistance isn't available: the server's AI key was rejected. You can keep planning manually.", "ai_not_connected") from None
            if exc.code == 404:
                logger.error("Gemini model %s is not available (set GEMINI_MODEL to a current model)", settings.GEMINI_MODEL)
                raise AIError("The configured AI model isn't available right now. You can keep planning manually.", "ai_model_unavailable") from None
            logger.warning("Gemini HTTP %s", exc.code)
            if exc.code in (500, 503):
                raise AIError("Google's AI service is busy right now. Try again in a minute. You can keep planning manually.", "ai_unavailable") from None
            raise AIError() from None
        except (TimeoutError, socket.timeout):
            raise AITimeout() from None
        except urllib.error.URLError as exc:
            if isinstance(getattr(exc, "reason", None), (TimeoutError, socket.timeout)):
                raise AITimeout() from None
            raise AIError("TripWise couldn't reach the AI service. Check your connection, or keep planning manually.", "ai_unavailable") from None

        meta = data.get("usageMetadata") or {}
        usage.prompt_tokens = int(meta.get("promptTokenCount") or 0)
        usage.output_tokens = int(meta.get("candidatesTokenCount") or 0)
        candidate = (data.get("candidates") or [{}])[0]
        if candidate.get("finishReason") in ("SAFETY", "BLOCKLIST", "PROHIBITED_CONTENT"):
            raise AIInvalidResponse("The AI declined that request. Try rephrasing it.", "ai_invalid_response")
        text = "".join(p.get("text", "") for p in (candidate.get("content") or {}).get("parts", []) if not p.get("thought"))
        try:
            parsed = json.loads(text)
        except (TypeError, ValueError):
            raise AIInvalidResponse() from None
        try:
            result = validate(parsed)
        except AIError:
            raise
        except (ValueError, KeyError, TypeError) as exc:
            logger.info("Rejected AI output for %s: %s", feature, exc)
            raise AIInvalidResponse() from None
    except AIError as exc:
        usage.status = exc.usage_status
        codes = exc.get_codes()
        usage.error_code = codes if isinstance(codes, str) else exc.default_code
        usage.latency_ms = int((time.monotonic() - started) * 1000)
        usage.save()
        raise

    usage.status = AIUsage.Status.OK
    usage.latency_ms = int((time.monotonic() - started) * 1000)
    usage.save()
    if key:
        store(key, feature, result)
    return result


def _charged(user, since) -> int:
    """Requests that count against a person's daily allowance: ones Google may have worked on.
    Outages, rejected models and Google rate limits don't use up anyone's allowance
    (the global limits still count every attempt, to protect the shared quota)."""
    S = AIUsage.Status
    return AIUsage.objects.filter(user=user, created_at__gte=since).filter(
        Q(status__in=[S.OK, S.INVALID, S.PENDING]) | Q(status=S.ERROR, error_code="ai_timeout")
    ).count()


def usage_summary(user) -> dict:
    since = timezone.now() - timedelta(days=1)
    used = _charged(user, since)
    return {"used_today": used, "daily_limit": settings.AI_USER_DAILY_LIMIT, "remaining_today": max(0, settings.AI_USER_DAILY_LIMIT - used), "model": settings.GEMINI_MODEL}
