"""
Django settings for the TripWise AI backend.

All secrets and environment-specific values are read from environment
variables (optionally loaded from backend/.env). See ENVIRONMENT_SETUP.md.
"""

from datetime import timedelta
from pathlib import Path
import os
import sys

import dj_database_url
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    return os.environ.get(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    return [v.strip() for v in os.environ.get(name, default).split(",") if v.strip()]


DEBUG = env_bool("DJANGO_DEBUG", False)
TESTING = len(sys.argv) > 1 and sys.argv[1] == "test"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if DEBUG or TESTING:
        SECRET_KEY = "dev-only-insecure-secret-key-change-me"
    else:
        raise RuntimeError("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is false.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # third party
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_filters",
    "channels",
    # local
    "apps.core",
    "apps.accounts",
    "apps.currencies",
    "apps.trips",
    "apps.locations",
    "apps.expenses",
    "apps.settlements",
    "apps.itinerary",
    "apps.restaurants",
    "apps.chat",
    "apps.notifications",
    "apps.analytics",
    "apps.ai",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    # Serves collected static files (the Django admin) from the backend process; Daphne doesn't.
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# --- Database -------------------------------------------------------------
# PostgreSQL is the supported database. DATABASE_URL example:
#   postgres://tripwise:tripwise@localhost:5432/tripwise
DATABASES = {
    "default": dj_database_url.parse(
        os.environ.get("DATABASE_URL", "postgres://tripwise:tripwise@localhost:5432/tripwise"),
        # Serverless functions (Vercel) freeze between requests, so held connections go stale there.
        conn_max_age=int(os.environ.get("DATABASE_CONN_MAX_AGE", 0 if os.environ.get("VERCEL") else 60)),
    )
}

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = os.environ.get("DJANGO_TIME_ZONE", "Asia/Singapore")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
# Vercel's filesystem is read-only apart from /tmp (which doesn't outlive the instance).
MEDIA_ROOT = Path(os.environ.get("MEDIA_ROOT", "/tmp/media" if os.environ.get("VERCEL") else BASE_DIR / "media"))
# Trip covers and avatars are not sensitive and are served by Django in every environment (fine for a
# small deployment; put a CDN or object storage in front for scale). Receipts are never served here:
# they go through an endpoint that checks trip membership.
SERVE_PUBLIC_MEDIA = env_bool("SERVE_PUBLIC_MEDIA", True)

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- Uploads ---------------------------------------------------------------
MAX_UPLOAD_SIZE = int(os.environ.get("MAX_UPLOAD_SIZE", 10 * 1024 * 1024))
DATA_UPLOAD_MAX_MEMORY_SIZE = MAX_UPLOAD_SIZE + 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 2_621_440

# --- REST framework ----------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_FILTER_BACKENDS": ["django_filters.rest_framework.DjangoFilterBackend"],
    "EXCEPTION_HANDLER": "apps.core.exceptions.api_exception_handler",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": os.environ.get("THROTTLE_ANON", "60/min"),
        "user": os.environ.get("THROTTLE_USER", "600/min"),
        "auth": os.environ.get("THROTTLE_AUTH", "20/min"),
        # Per account, whatever the IP: slows password guessing and reset-email floods against one person.
        "reset_email": os.environ.get("THROTTLE_RESET_EMAIL", "5/h"),
        "invite_code": os.environ.get("THROTTLE_INVITE_CODE", "20/min"),
    },
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
}
if TESTING:
    REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {k: "10000/min" for k in REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]}
    PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    EMAIL_SEND_SYNC = True
if DEBUG:
    REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"].append("rest_framework.renderers.BrowsableAPIRenderer")

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=int(os.environ.get("JWT_ACCESS_MINUTES", 15))),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=int(os.environ.get("JWT_REFRESH_DAYS", 7))),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}
# The refresh token is delivered as an httpOnly cookie scoped to the auth API.
JWT_REFRESH_COOKIE = "tw_refresh"
JWT_REFRESH_COOKIE_PATH = "/api/auth/"
JWT_SESSION_HINT_COOKIE = "tw_signed_in"  # readable "a session exists" flag, never a token
JWT_COOKIE_SECURE = env_bool("JWT_COOKIE_SECURE", not DEBUG)
JWT_COOKIE_SAMESITE = os.environ.get("JWT_COOKIE_SAMESITE", "Lax")

# --- CORS / CSRF -------------------------------------------------------------
CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
CORS_ALLOW_CREDENTIALS = True
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")

# --- Channels ------------------------------------------------------------------
REDIS_URL = os.environ.get("REDIS_URL", "")
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {"BACKEND": "channels_redis.core.RedisChannelLayer", "CONFIG": {"hosts": [REDIS_URL]}}
    }
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

# --- Email ----------------------------------------------------------------------
# Credentials come only from the environment (backend/.env locally, env_file in Docker Compose).
# Without EMAIL_HOST, emails are printed to the console instead of being sent.
SMTP_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = os.environ.get("EMAIL_HOST", "").strip()
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", 587))
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "").strip()
# Google shows App Passwords in groups ("abcd efgh ijkl mnop"); the spaces are not part of it.
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "").replace(" ", "").strip()
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)
if EMAIL_USE_TLS and EMAIL_USE_SSL:
    EMAIL_USE_SSL = False  # Mutually exclusive in Django; STARTTLS on 587 is what Gmail expects.
EMAIL_TIMEOUT = int(os.environ.get("EMAIL_TIMEOUT", 15))  # seconds; a slow SMTP server never hangs a request
EMAIL_BACKEND = os.environ.get("EMAIL_BACKEND", "").strip() or (SMTP_BACKEND if EMAIL_HOST else "django.core.mail.backends.console.EmailBackend")
if EMAIL_BACKEND == SMTP_BACKEND and not (EMAIL_HOST and EMAIL_HOST_USER and EMAIL_HOST_PASSWORD):
    # Half-configured SMTP would fail on every send; print to the console instead and say why (no values shown).
    missing = [n for n, v in (("EMAIL_HOST", EMAIL_HOST), ("EMAIL_HOST_USER", EMAIL_HOST_USER), ("EMAIL_HOST_PASSWORD", EMAIL_HOST_PASSWORD)) if not v]
    print(f"[TripWise] SMTP email is not fully configured (missing: {', '.join(missing)}); emails will be printed to the console.", file=sys.stderr)
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "").strip() or (f"TripWise AI <{EMAIL_HOST_USER}>" if EMAIL_HOST_USER else "TripWise AI <no-reply@tripwise.local>")
SERVER_EMAIL = DEFAULT_FROM_EMAIL
EMAIL_SUBJECT_PREFIX = ""
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:3000").rstrip("/")
# Password reset links are single-use and short-lived; email verification links use PASSWORD_RESET_TIMEOUT (Django's default, 3 days).
EMAIL_SEND_SYNC = globals().get("EMAIL_SEND_SYNC", False)
LOGIN_MAX_FAILURES = int(os.environ.get("LOGIN_MAX_FAILURES", 10))
PASSWORD_RESET_LINK_TIMEOUT = int(os.environ.get("PASSWORD_RESET_LINK_TIMEOUT", 3600))

# --- Integrations (all optional) --------------------------------------------------
GOOGLE_OAUTH_CLIENT_ID = os.environ.get("GOOGLE_OAUTH_CLIENT_ID", "")
EXCHANGE_RATE_PROVIDER = os.environ.get("EXCHANGE_RATE_PROVIDER", "open-er-api")
# Every expense also stores its rate into this currency when recorded (SGD-first display).
HOME_CURRENCY = os.environ.get("HOME_CURRENCY", "SGD").upper()
AI_PROVIDER = os.environ.get("AI_PROVIDER", "none")

# --- Gemini (server-side only; never sent to the frontend) -------------------------
# AI is only called on an explicit user action. Limits keep usage inside the free tier;
# nothing here enables billing or switches model automatically.
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
GEMINI_TIMEOUT_SECONDS = int(os.environ.get("GEMINI_TIMEOUT_SECONDS", 45))
GEMINI_THINKING_BUDGET = int(os.environ.get("GEMINI_THINKING_BUDGET", 512))
AI_USER_DAILY_LIMIT = int(os.environ.get("AI_USER_DAILY_LIMIT", 40))
AI_GLOBAL_DAILY_LIMIT = int(os.environ.get("AI_GLOBAL_DAILY_LIMIT", 200))
AI_GLOBAL_PER_MINUTE = int(os.environ.get("AI_GLOBAL_PER_MINUTE", 8))
AI_RATE_LIMIT_COOLDOWN_SECONDS = int(os.environ.get("AI_RATE_LIMIT_COOLDOWN_SECONDS", 60))
AI_CACHE_HOURS = int(os.environ.get("AI_CACHE_HOURS", 24))

# --- Maps, places and routing (Geoapify, optional) ----------------------------------------
# Server-side key only. Without it, members add places by pin or coordinates and no routes are shown.
GEOAPIFY_API_KEY = os.environ.get("GEOAPIFY_API_KEY", "").strip()
PLACES_PROVIDER = os.environ.get("PLACES_PROVIDER", "geoapify" if GEOAPIFY_API_KEY else "none")
GEOAPIFY_TIMEOUT_SECONDS = int(os.environ.get("GEOAPIFY_TIMEOUT_SECONDS", 10))
# TripWise's own daily cap on Geoapify calls, below the free plan's 3,000 credits/day.
GEOAPIFY_DAILY_LIMIT = int(os.environ.get("GEOAPIFY_DAILY_LIMIT", 2000))
# Place photos from Wikipedia/Wikimedia Commons (free, keyless). Wikimedia asks clients to send a
# User-Agent with a way to contact the operator; set PROVIDER_USER_AGENT in production.
PROVIDER_USER_AGENT = os.environ.get("PROVIDER_USER_AGENT", "").strip()
WIKIMEDIA_DAILY_LIMIT = int(os.environ.get("WIKIMEDIA_DAILY_LIMIT", 600))
ROUTE_CACHE_DAYS = int(os.environ.get("ROUTE_CACHE_DAYS", 7))
SEARCH_CACHE_DAYS = int(os.environ.get("SEARCH_CACHE_DAYS", 7))

# --- Weather (Open-Meteo, keyless, free for non-commercial use) ---------------------------
WEATHER_PROVIDER = os.environ.get("WEATHER_PROVIDER", "open-meteo")  # "open-meteo" or "none"
WEATHER_CACHE_HOURS = int(os.environ.get("WEATHER_CACHE_HOURS", 3))

# The test suite must never contact Gemini, Geoapify, Open-Meteo or the exchange-rate service; tests opt in with mocked transports.
if len(sys.argv) > 1 and sys.argv[1] == "test":
    AI_PROVIDER, GEMINI_API_KEY = "none", ""
    GEOAPIFY_API_KEY, PLACES_PROVIDER, WEATHER_PROVIDER = "", "none", "none"
    EXCHANGE_RATE_PROVIDER = "sample"  # nor fetch live exchange rates
    # Nor use the developer's Google client or SMTP account (Django's runner uses the in-memory mail backend).
    GOOGLE_OAUTH_CLIENT_ID = ""
    EMAIL_HOST, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD = "", "", ""

# --- Security hardening for non-debug deployments -------------------------------------
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = "DENY"
    # Hosting platforms usually terminate HTTPS; turn these on once the site is HTTPS-only (see DEPLOYMENT.md).
    SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", False)
    SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]  # platform health checks often use plain HTTP
    SECURE_HSTS_SECONDS = int(os.environ.get("SECURE_HSTS_SECONDS", 0))

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": os.environ.get("LOG_LEVEL", "INFO")},
    "loggers": {"django.request": {"level": "ERROR" if TESTING else "WARNING"}},
}
