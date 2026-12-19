# Deploying TripWise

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
Daphne on `$PORT`, default 8000). Health check path: **`/api/health/`** (returns `{"status": "ok"}`
and checks the database).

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
| Multiple backend instances | `REDIS_URL` | Without it, chat messages reach only users connected to the same instance. One instance needs no Redis. |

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
together (see ENVIRONMENT_SETUP.md).
