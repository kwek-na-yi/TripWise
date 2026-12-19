# TripWise

**TripWise AI** — *Plan together. Spend smarter. Travel better.*

TripWise AI is a multi-user travel planning and group expense platform: shared trips,
expense tracking and splitting, reimbursements, financial analytics, collaborative
itineraries, food discovery, maps, group chat and notifications. The AI layer is
architected but intentionally **not connected** in v1 (see `EXTERNAL_INTEGRATIONS.md`).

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
