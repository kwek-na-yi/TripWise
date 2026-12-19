# TripWise

**TripWise AI** — *Plan together. Spend smarter. Travel better.*

TripWise AI is a multi-user travel companion: shared trips, collaborative itineraries with an
AI day planner, discovery of things to do and places to eat, maps, group chat and notifications,
with group expenses, splits, reimbursements and budgets alongside. Amounts are shown SGD-first
using each expense's recorded historical rate. AI (Gemini) is optional and off unless a key is
set on the server; it only suggests, and members decide (see `EXTERNAL_INTEGRATIONS.md`).

## Repository layout

```
backend/    Django 5.2 + Django REST Framework + Channels (Python 3.12)
frontend/   Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4
docker-compose.yml   PostgreSQL 16 (and optional full-stack profile)
```

## Quick start

```bash
# 1. Database
docker compose up -d db

# 2. Backend
cd backend
python -m venv .venv
.venv/Scripts/activate          # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
cp .env.example .env            # then set DJANGO_SECRET_KEY
python manage.py migrate
python manage.py seed_currencies
python manage.py runserver      # http://127.0.0.1:8000 (ASGI via Daphne)

# 3. Frontend
cd ../frontend
npm install
npm run dev                     # http://localhost:3000
```

See `ENVIRONMENT_SETUP.md` for details, `ARCHITECTURE.md` for the design and
`BUILD_PROGRESS.md` for the current state of the build.

## Features (v1)

| Area | What you get |
|---|---|
| Accounts | Email/password with JWT (httpOnly refresh cookie), password reset, email verification, optional Google sign-in, profile with home currency |
| Global | Overview across trips (home-currency totals, next trip, deadlines, activity, invitations), My Trips, Currency Converter (sample rates clearly labelled, manual overrides), Notifications, Settings |
| Trips | Roles (admin, co-admin, member), 30-minute invitation codes, email invitations, activity feed |
| Expenses | PLANNED, PENDING PAYMENT, OVERDUE, PAID; equal, fixed and percentage splits validated on the server with exact Decimal maths; historical exchange rates; receipts; rule-based quick entry |
| Settlements | Pairwise balances, partial and multiple paybacks by any method, confirm/reject, suggested transfers. Reimbursements are never counted as spending |
| Expense intelligence | Overview, Transactions, Settlements and Insights tabs; budget health, forecast, category goals, rule-based insights (fronting group costs ≠ biggest spender) |
| Analytics | Accessible charts, each with a table view; daily and cumulative spend, categories, member contributions |
| Smart itinerary | Day plans with a deterministic engine: overlaps, impossible timings, unknown travel times (never invented), packed days, nearby clusters, locked stops, auto-schedule |
| Food discovery | Shared restaurant list, votes, wishlists, compare up to 4, member-entered vs verified data kept apart |
| Map | Leaflet + OpenStreetMap, category filters, pick-on-map, itinerary stop order as straight lines (not routes) |
| Group chat | WebSocket delivery with a polling fallback, announcements, edit/delete, unread state |
| Notifications | Expense, payment-deadline, reimbursement, invitation, itinerary and announcement notifications; mark read/unread/all |
| AI (optional, Gemini) | Day planner with keep/skip/edit/refine/undo before anything is saved, Discover ideas, budget guidance and an assistant. Rate-limited, cached, validated, clearly labelled; off without a server key |

## Demo data

```bash
cd backend
python manage.py seed_demo --reset   # DEBUG only
```

This creates "Taipei Food Trip (demo)" with four members, expenses, reimbursements, an itinerary and
restaurants. The command prints the demo logins (`alex@demo.tripwise.local` and friends).

## Tests

```bash
cd backend  && python manage.py test apps            # 152 backend tests
cd frontend && npm run typecheck && npm run lint
cd frontend && npm run test:e2e                      # 12 Playwright journeys (stack must be running)
```

## Documentation

| Document | Contents |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System design, apps, conventions, financial rules, security |
| [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md) | Tables, relationships and constraints |
| [`API_DOCUMENTATION.md`](API_DOCUMENTATION.md) | REST endpoints, WebSocket protocol, error format |
| [`ENVIRONMENT_SETUP.md`](ENVIRONMENT_SETUP.md) | Local setup, environment variables, Docker, production notes |
| [`EXTERNAL_INTEGRATIONS.md`](EXTERNAL_INTEGRATIONS.md) | Rates, maps, places, AI and how to plug in providers |
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | Vercel frontend, backend container, PostgreSQL: settings and checks |
| [`TESTING.md`](TESTING.md) | Backend, static and end-to-end testing |
| [`DEVELOPMENT_ROADMAP.md`](DEVELOPMENT_ROADMAP.md) | What's next |
| [`BUILD_PROGRESS.md`](BUILD_PROGRESS.md) | Build status, branches, commits, known issues |

## Git workflow

Work happens on `feature/*` branches, each built on the previous one. Nothing is merged into `main`
automatically: review and merge through pull requests. Never commit `.env` files or other secrets
(see `EXTERNAL_INTEGRATIONS.md`, "Secrets").
