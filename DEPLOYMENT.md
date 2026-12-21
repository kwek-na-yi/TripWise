# Deploying TripWise

> **Status:** live, all on Vercel. Frontend: https://tripwiseapp.vercel.app (also tripwise-delta-eight.vercel.app; project
> `tripwise`). Backend: https://tripwise-api-five.vercel.app (project `tripwise-api`, root `backend`,
> Python function via `backend/api/index.py`). Database: Neon Postgres `tripwise-db` from the Vercel
> marketplace, connected to `tripwise-api` (it sets `DATABASE_URL`). On Vercel, live chat polls
> (`NEXT_PUBLIC_WS_URL=off`) and uploads only last for the life of a function instance.
> `render.yaml` remains an alternative that keeps WebSockets and the Docker image.
>
> Redeploy: `cd backend && vercel deploy --prod`, then `cd frontend && vercel deploy --prod`.
> Migrations run from a workstation against `DATABASE_URL_UNPOOLED` (`vercel env pull`), never at
> request time.

TripWise runs as three pieces. Locally they are `npm run dev`, `manage.py runserver` and PostgreSQL;
in production:

| Piece | What it is | Where it can run |
|---|---|---|
| Frontend | Next.js 16 app (`frontend/`) | Vercel (or any Node host / the frontend Docker image) |
| Backend | Django + DRF + Channels, served by Daphne (`backend/Dockerfile`) | Any host that runs a Docker container and allows WebSockets |
| Database | PostgreSQL 15+ | Any managed PostgreSQL |
| Optional | Redis | Only when you run more than one backend instance (chat fan-out) |

```
Browser ──HTTPS──▶ Vercel (Next.js) ──/api, /media rewrite──▶ Backend (Daphne) ──▶ PostgreSQL
   └──────────────WSS (live chat, direct)────────────────────────▶ Backend
```

The browser talks to the frontend's own domain for `/api` and `/media`: Next.js rewrites them to the
backend (`frontend/next.config.ts`). That keeps the refresh-token cookie first-party and avoids CORS
for normal requests. Live chat is the exception: Vercel can't proxy WebSockets, so the browser
connects to the backend directly using `NEXT_PUBLIC_WS_URL`.

> Free tiers change often and can sleep, expire or limit hours. Check each provider's current terms
> before relying on one; nothing here needs a paid plan or a card to try. Never commit `.env` files
> or paste secrets into issues or chats. Set them in each platform's environment settings.

## 1. Database

1. Create a PostgreSQL database and copy its connection string.
2. You'll use it as `DATABASE_URL`, e.g. `postgres://USER:PASSWORD@HOST:5432/DBNAME?sslmode=require`.

Migrations run automatically when the backend container starts (`manage.py migrate`), followed by
`seed_currencies`. Back up the database with your provider's backups or `pg_dump`.

## 2. Backend

Deploy `backend/` as a Docker service (the Dockerfile collects static files at build time and starts
Daphne on `$PORT`, default 8000). Health check path: **`/api/health/`**. It returns 200 with
`{"status": "ok", "database": true}`, or **503** with `"status": "degraded"` when the database can't
be reached, so platforms stop routing traffic to a broken instance.

### Required environment

| Variable | Value |
|---|---|
| `DJANGO_DEBUG` | `False` |
| `DJANGO_SECRET_KEY` | A long random string, e.g. `python -c "import secrets; print(secrets.token_urlsafe(64))"` |
| `DJANGO_ALLOWED_HOSTS` | The backend's hostname, e.g. `tripwise-api.example.com` |
| `DATABASE_URL` | From step 1 |
| `FRONTEND_URL` | `https://your-frontend.example.com` (used in email links) |
| `CORS_ALLOWED_ORIGINS` | `https://your-frontend.example.com`. **Also used to check WebSocket origins.** |
| `CSRF_TRUSTED_ORIGINS` | `https://your-frontend.example.com` |

### Recommended once HTTPS works

| Variable | Value |
|---|---|
| `SECURE_SSL_REDIRECT` | `True` (the health check stays reachable over HTTP) |
| `SECURE_HSTS_SECONDS` | Start small (e.g. `3600`), raise to `31536000` once you're sure |
| `JWT_COOKIE_SECURE` | Already `True` when `DJANGO_DEBUG=False` |

### Optional features

Everything else in `backend/.env.example` is optional. Without these keys, the app keeps working
manually:

| Feature | Variables | Notes |
|---|---|---|
| Email (verification, reset, invitations) | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL` | Gmail needs an App Password (see ENVIRONMENT_SETUP.md). Some hosts block outbound SMTP ports; check with `python manage.py email_test --check-connection` in a shell on the host. |
| Google sign-in | `GOOGLE_OAUTH_CLIENT_ID` | In Google Cloud Console add your frontend URL to **Authorized JavaScript origins**. |
| AI (Gemini) | `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, limits `AI_USER_DAILY_LIMIT`, `AI_GLOBAL_DAILY_LIMIT` | The key stays on the server. Keep the limits low on a public deployment. |
| Place search and routes | `GEOAPIFY_API_KEY`, `GEOAPIFY_DAILY_LIMIT` | Server key only. The daily cap counts Geoapify credits. |
| Exchange rates | `EXCHANGE_RATE_PROVIDER` (default `open-er-api`) | Free, no key: ExchangeRate-API's open endpoint, daily rates with attribution shown in the app. The backend refreshes when stored rates are over 12 h old and tries at most once an hour. Set `sample` only for offline demos (rates are then flagged as sample). Expenses keep the rate they were recorded with. |
| Multiple backend instances | `REDIS_URL` | Without it, chat messages reach only users connected to the same instance. One instance needs no Redis. |

### Where to host the backend

Any platform that runs a Dockerfile, keeps WebSockets open and offers a persistent disk works.
Examples people use: Render, Railway, Fly.io, Koyeb, or a small VPS with Docker. Compare them on:

- **WebSockets** for live chat (all of the above support them; some serverless platforms don't).
- **Persistent volume** for `MEDIA_ROOT`, or uploads vanish on redeploy.
- **Sleep on idle**: free plans often sleep; the first request after a nap is slow and live chat
  drops until the service wakes.
- **Managed PostgreSQL**: some free databases expire after a set period. Check before relying on one,
  and keep `pg_dump` backups.

Settings for any of them: build from `backend/Dockerfile`, health check `/api/health/`, port from
`$PORT`, and the environment above. Vercel itself isn't suitable for the backend (no long-lived
WebSockets or persistent disk).

### Render Blueprint

[`render.yaml`](render.yaml) describes the backend (`tripwise-api`, Docker, free plan) and its
database (`tripwise-db`, free PostgreSQL). Open
<https://dashboard.render.com/blueprint/new?repo=https://github.com/kwek-na-yi/TripWise> while
signed in to Render (or New → Blueprint), then fill in the secrets it asks for (`sync: false`):
`GEMINI_API_KEY`, `GEOAPIFY_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET`, `EMAIL_HOST_USER`,
`EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL`. Leave one empty and only that feature is off.

On start the service migrates, loads currencies and the demo trip (`seed_demo --force`, which is
idempotent), then serves HTTP and WebSockets with Daphne on `$PORT`. This exact command was checked
in the backend image with `DJANGO_DEBUG=false` against an empty database: migrations, seed, health
200, and sign-in sets `Secure` cookies.

Free-plan limits to tell testers about: the service sleeps after 15 minutes idle (the next visit
takes about a minute), the free database expires after 30 days, and there is no persistent disk,
so uploaded photos and receipts disappear on restart. Render may also block outgoing SMTP on free
instances, in which case verification and reset emails don't arrive (sign-in still works).

Then point Vercel at it (section 3): `BACKEND_URL=https://tripwise-api.onrender.com` and
`NEXT_PUBLIC_WS_URL=wss://tripwise-api.onrender.com` (use the URL Render shows if the name was
taken), and redeploy the frontend.

### Uploaded files

Trip covers, avatars and receipts are stored under `MEDIA_ROOT` (default `backend/media`).
**Container filesystems are usually wiped on redeploy**: attach a persistent volume and point
`MEDIA_ROOT` at it (e.g. `MEDIA_ROOT=/data/media`), or uploads will disappear.

- Covers and avatars are served publicly by the backend at `/media/covers/…` and `/media/avatars/…`
  (`SERVE_PUBLIC_MEDIA=True`, the default). Put a CDN in front for heavy traffic.
- Receipts are never public. They are only downloadable through the expense endpoint, which checks
  trip membership.
- Object storage (S3 and similar) isn't built in yet.

The Django admin's CSS and JS are served by WhiteNoise from the image; no extra setup.

### Scheduled job

Payment-deadline reminders are created when someone opens the app. To send them even when nobody
does, run `python manage.py send_deadline_reminders` once a day with your host's cron or scheduled
job feature, using the same image and environment.

## 3. Frontend on Vercel

1. Import the repository and set **Root Directory** to `frontend`. The framework preset is Next.js;
   the defaults (`npm install`, `next build`) work.
2. Environment variables:

| Variable | Value |
|---|---|
| `BACKEND_URL` | `https://tripwise-api.example.com` (no trailing slash). Used by the `/api` and `/media` rewrites on the server. |
| `NEXT_PUBLIC_WS_URL` | `wss://tripwise-api.example.com`. **Required on Vercel**: without it the browser tries `:8000` on the frontend's host and live chat stays offline. |
| `NEXT_PUBLIC_GEOAPIFY_MAP_KEY` | Optional vector map tiles. Use a **separate** Geoapify key restricted to your frontend domain; never the server key. |

3. Deploy, then add the Vercel domain (and any custom domain) to the backend's
   `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS` and `FRONTEND_URL`, and redeploy the backend.
   Preview deployments get their own URLs. Add them too if you want chat to work on previews.

`NEXT_PUBLIC_*` values are built into the browser bundle: redeploy after changing them, and never put
secrets in them.

## 4. Check the deployment

1. `https://BACKEND/api/health/` → `{"status": "ok", "database": true}`.
2. Open the frontend, register, verify the email (or read the link from the backend logs when email
   isn't configured), create a trip.
3. Open the trip's chat in two browsers: messages should appear live. If they appear only after a
   refresh, check `NEXT_PUBLIC_WS_URL` and that the frontend origin is in `CORS_ALLOWED_ORIGINS`.
4. Upload a trip cover, redeploy the backend and check the cover is still there (persistent volume).
5. Optional: `python manage.py check --deploy` in a shell on the backend host.

## Running the same setup locally with Docker

`docker compose --profile full up -d --build` starts PostgreSQL, the backend and the frontend images
together (see ENVIRONMENT_SETUP.md). Plain `docker compose up -d` starts only PostgreSQL, for
development with `runserver` and `npm run dev`.

- **Health checks:** `db` uses `pg_isready`; `backend` calls `/api/health/` from inside the
  container (the slim image has no curl). The backend waits for a healthy database and the frontend
  waits for a healthy backend, so `docker compose ps` shows `healthy` once everything is ready.
- **Data lives in named volumes** (`pgdata` for the database, `media` for uploads). `docker compose
  down` keeps them. **Never run `docker compose down -v`** unless you mean to delete every trip and
  upload; back up first with `docker compose exec db pg_dump -U tripwise tripwise > backup.sql`.
- **Map style in the frontend image:** `NEXT_PUBLIC_*` values are baked in at build time. Export
  `NEXT_PUBLIC_GEOAPIFY_MAP_KEY` (a browser key restricted to your domain) or
  `NEXT_PUBLIC_MAP_STYLE_URL` in your shell, or put them in a root `.env` (git-ignored), before
  `--build`.
- The backend container reads `backend/.env` (git-ignored) for its keys. Nothing secret is baked
  into either image.

Last verified on 21 Dec 2026: the backend image built, migrated a fresh database, served
`/api/health/` and passed the in-container health check in about 15 seconds.
