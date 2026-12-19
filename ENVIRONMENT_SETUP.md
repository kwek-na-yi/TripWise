# Environment setup

## Prerequisites

* Python 3.12
* Node.js 20+ (22 recommended) and npm
* Docker Desktop (for PostgreSQL), or a local PostgreSQL 16
* Google Chrome (only for running the Playwright end-to-end tests)

No paid services or API keys are needed.

## 1. Database

```bash
docker compose up -d db          # PostgreSQL 16 on localhost:5432, user/password/db: tripwise
```

Override with `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` in your shell or a
root `.env` (git-ignored) if needed.

## 2. Backend

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate            # Windows (Git Bash: source .venv/Scripts/activate; macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
cp .env.example .env              # set DJANGO_SECRET_KEY to a long random string
python manage.py migrate
python manage.py seed_currencies  # currencies + clearly labelled SAMPLE exchange rates
python manage.py runserver        # http://127.0.0.1:8000, served by Daphne (HTTP + WebSockets)
```

Optional:

```bash
python manage.py seed_demo --reset          # DEBUG only: demo trip with 4 users (see below)
python manage.py send_deadline_reminders    # payment due/overdue reminders (cron-friendly; also runs lazily)
python manage.py refresh_rates              # re-store rates from EXCHANGE_RATE_PROVIDER
python manage.py createsuperuser            # Django admin at /admin/
```

`seed_demo` creates `alex@`, `bella@`, `chen@` and `dina@demo.tripwise.local` with a shared development
password printed by the command (see `apps/core/management/commands/seed_demo.py`). It refuses to run
unless `DJANGO_DEBUG=true`. Never use these accounts outside local development.

### Backend environment variables (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `DJANGO_DEBUG` | `false` | Development mode |
| `DJANGO_SECRET_KEY` | dev-only key when DEBUG | Required when DEBUG is off; unique and secret per environment |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated |
| `DATABASE_URL` | `postgres://tripwise:tripwise@localhost:5432/tripwise` | |
| `FRONTEND_URL` | `http://localhost:3000` | Links in emails |
| `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS` | localhost:3000 | Also the allowed WebSocket origins |
| `EMAIL_BACKEND`, `EMAIL_HOST` … `DEFAULT_FROM_EMAIL`, `EMAIL_TIMEOUT` | empty | SMTP email. Without host, user and password, emails print to the console (see *Sending real email* below) |
| `REDIS_URL` | empty | Channels layer for multiple processes; in-memory when empty |
| `GOOGLE_OAUTH_CLIENT_ID` | empty | Enables "Sign in with Google" |
| `EXCHANGE_RATE_PROVIDER` | `sample` | Only `sample` ships in v1 |
| `AI_PROVIDER` | `none` | `none` (AI off) or `gemini` |
| `GEMINI_API_KEY` | empty | Server-side only. Get a free key in Google AI Studio; never commit it or use a `NEXT_PUBLIC_` variable |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any current Gemini model your key can use. TripWise never changes it by itself |
| `GEMINI_TIMEOUT_SECONDS` | `45` | Per request |
| `GEMINI_THINKING_BUDGET` | `512` | Only applied to 2.5-series models |
| `AI_USER_DAILY_LIMIT` / `AI_GLOBAL_DAILY_LIMIT` / `AI_GLOBAL_PER_MINUTE` | `40` / `200` / `8` | TripWise's own limits; keep them within your Gemini quota |
| `AI_RATE_LIMIT_COOLDOWN_SECONDS` | `60` | Pause after Google returns 429 |
| `AI_CACHE_HOURS` | `24` | Identical requests are served from cache |
| `HOME_CURRENCY` | `SGD` | Currency each expense's historical rate is recorded in, and the default display currency |

**Turning on AI:** add `AI_PROVIDER=gemini` and `GEMINI_API_KEY=…` to `backend/.env`, then restart the
backend (env is read at start-up). `GET /api/trips/<id>/ai/status/` should report `connected: true`.
| `GEOAPIFY_API_KEY` | empty | Optional. Turns on place search and routes (free plan, no card). Server-side only |
| `PLACES_PROVIDER` | `geoapify` if the key is set, else `none` | |
| `GEOAPIFY_DAILY_LIMIT` | `2000` | TripWise's own cap in Geoapify **credits** per 24 h (a search is 1; a route is stops − 1), below the free plan's 3,000 |
| `GEOAPIFY_TIMEOUT_SECONDS` / `ROUTE_CACHE_DAYS` / `SEARCH_CACHE_DAYS` | `10` / `7` / `7` | |
| `WEATHER_PROVIDER` | `open-meteo` | `none` turns weather off. Open-Meteo's free API is for non-commercial use |
| `WEATHER_CACHE_HOURS` | `3` | |
| `THROTTLE_ANON`, `THROTTLE_USER`, `THROTTLE_AUTH`, `THROTTLE_INVITE_CODE` | 60/min, 600/min, 20/min, 20/min | Rate limits |
| `JWT_COOKIE_SAMESITE` | `Lax` | Refresh cookie |

## 3. Frontend

```bash
cd frontend
npm install
npm run dev                       # http://localhost:3000
```

Optional `frontend/.env.local` (see `frontend/.env.example`): `BACKEND_URL`, `NEXT_PUBLIC_WS_URL`,
`NEXT_PUBLIC_GEOAPIFY_MAP_KEY` (a separate, domain-restricted key for map tiles only),
`NEXT_PUBLIC_MAP_STYLE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION`.

**Turning on place search and routes:** create a free account at geoapify.com, create an API key,
add `GEOAPIFY_API_KEY=…` to `backend/.env` and restart the backend. The Map page then shows a working
search box and Walking/Driving route buttons. Don't enable a paid plan; TripWise stays within the free
tier with `GEOAPIFY_DAILY_LIMIT`.

**Sending real email (Gmail SMTP):**

1. On the Google account, turn on 2-Step Verification, then create an App Password
   (Google Account → Security → App passwords). Copy the 16 characters; spaces are fine.
2. In `backend/.env`, set `EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend`,
   `EMAIL_HOST=smtp.gmail.com`, `EMAIL_PORT=587`, `EMAIL_USE_TLS=True`, `EMAIL_HOST_USER=<gmail address>`,
   `EMAIL_HOST_PASSWORD=<app password>` and `DEFAULT_FROM_EMAIL=TripWise <gmail address>`.
   Edit the existing lines; don't add duplicates.
3. Restart the backend. With Docker Compose, recreate the container so it re-reads `env_file`:
   `docker compose --profile full up -d --force-recreate backend` (`docker compose restart` does **not** reload it).
4. Test safely, from `backend/`:
   * `python manage.py email_test`: shows the configuration (the password is never printed).
   * `python manage.py email_test --check-connection`: logs in to Gmail and sends nothing.
   * `python manage.py email_test --preview <folder>`: writes every email as HTML/text files.
   * `python manage.py email_test --send-to <your address> --yes`: sends four `[Test]` samples with
     dummy links to that one address. Without `--yes` it's a dry run.

Gmail's free accounts allow roughly 500 messages a day and always send as the authenticated address.
If sending fails, requests still succeed and the log records only the error type and SMTP code.

> **OneDrive / synced folders:** Next.js may log "waiting for filesystem to settle" and the first
> navigation can be slow. Keeping the repo outside a synced folder avoids it.

## 4. Full stack in Docker (optional)

```bash
cp backend/.env.example backend/.env   # set DJANGO_SECRET_KEY
docker compose --profile full up --build
```

This runs PostgreSQL, the backend (migrations and currency seeding on start, Daphne on :8000) and a
production build of the frontend on :3000. `BACKEND_URL` and `NEXT_PUBLIC_WS_URL` are frontend
**build** arguments in `docker-compose.yml`.

## Production notes

* Set `DJANGO_DEBUG=false`, a strong `DJANGO_SECRET_KEY`, real `DJANGO_ALLOWED_HOSTS` and HTTPS origins.
  Secure cookies, `nosniff` and the forwarded-proto SSL header turn on automatically when DEBUG is off.
  Configure HSTS and HTTPS redirects at your reverse proxy (or via Django's `SECURE_HSTS_*` settings).
* Use `REDIS_URL` when running more than one backend process, so chat broadcasts reach every socket.
* Schedule `send_deadline_reminders` daily if users may not open the app before deadlines.
* Serve `/media/receipts/` only through the API (it is never exposed as static files).
