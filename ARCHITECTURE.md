# Architecture

TripWise AI is a two-tier web application: a Django API (with WebSockets via Channels)
and a client-rendered Next.js workspace, backed by PostgreSQL.

```
Browser ──► Next.js (localhost:3000)
              │  /api/*, /media/*  ──rewrite──►  Django REST API (127.0.0.1:8000, Daphne/ASGI)
              │                                       │
              └─ ws://<host>:8000/ws/trips/<id>/chat/ ─┤  Channels (in-memory or Redis layer)
                                                      ▼
                                                PostgreSQL 16
```

* The browser only talks to Next.js for HTTP. Next rewrites `/api` and `/media` to Django,
  so the refresh-token cookie stays first-party and no CORS is needed in the browser.
* WebSockets go straight to Daphne (Next's proxy doesn't carry them). The socket is
  delivery-only; all writes use the REST API.

## Backend (`backend/`)

Django 5.2 + DRF + Channels, one app per domain under `apps/`:

| App | Responsibility |
|---|---|
| `core` | Shared pieces: error envelope, `TripScopedMixin` permissions, Decimal money helpers (`q`, `allocate`), audit `record()`, test factories, `seed_demo` |
| `accounts` | Email-based `User`, `UserProfile` (home currency), JWT login/refresh (refresh in an httpOnly cookie), password reset, email verification, optional Google sign-in |
| `currencies` | Currencies, rates (provider / sample / per-user manual override), conversion with `resolve_rate()` |
| `trips` | Trips, memberships and roles (ADMIN, CO_ADMIN, MEMBER), invitation codes and email invitations, audit log / activity feed |
| `locations` | Saved places with coordinates; `PlacesProvider` abstraction (default: none) |
| `expenses` | Expenses with PLANNED / PENDING / PAID (+ derived OVERDUE), exact Decimal splits (equal, fixed, percentage), vendor payments, receipts, spending goals, rule-based text parser |
| `settlements` | Pairwise balances from paid expenses, reimbursements (partial, multiple, any method) with confirm / reject / cancel |
| `analytics` | Budget, forecast, categories, daily series, member contributions, health flags, rule-based insights, global overview |
| `itinerary` | Days and stops plus a deterministic engine (conflicts, unknown travel, packed days, clusters, auto-schedule) |
| `restaurants` | Food places on top of saved locations, votes, wishlists, comparison |
| `chat` | Trip chat (REST + WebSocket consumer), announcements, read state |
| `notifications` | In-app notifications, deadline reminders (lazy + `send_deadline_reminders`) |
| `ai` | AI service interfaces, not-connected placeholders, private conversation storage, read-only trip context |

### Conventions

* **Every trip endpoint is scoped** through `TripScopedMixin`: non-members get 404 (not 403) so
  trip ids don't leak; `require_manager()` guards admin actions.
* **Business logic lives in `services.py`** inside `transaction.atomic`, with `select_for_update`
  where concurrent writes could double-count (e.g. reimbursements reserve the amount owed).
* **Money is `Decimal` end-to-end**, quantised to 2 dp; allocations use largest-remainder so splits
  always sum exactly. JSON carries money as strings. The frontend never computes authoritative figures.
* **Errors** use one envelope: `{"error": {"code", "message", "details"}}`; business rule violations
  raise `BusinessRuleError(message, code=...)`.
* **Notifications** go through `notify()` which skips the actor and supports idempotent `dedupe_key`s.

### Financial model (key rules)

* Only **PAID** expenses create debts. The payer is owed each participant's share.
* **Reimbursements are never expenditure.** They only move balances between members.
* "Paid for group" (fronted money) is separate from "personal share" (consumption); insights never
  label someone the biggest spender for fronting group costs.
* Each expense stores the original amount, currency and the **historical rate** into the trip's base
  currency at recording time (`rate_source`: IDENTITY, PROVIDER, SAMPLE or MANUAL).

### Itinerary engine

`apps/itinerary/engine.py` is pure Python (no I/O) and deterministic. It never invents travel
times: a missing `travel_minutes` becomes a `travel_unknown` issue, and auto-schedule treats it as zero
but says so. Locked stops stay fixed; if they can't be reached, it reports `locked_conflict`.

## Frontend (`frontend/`)

Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Recharts, Lucide, Leaflet.

* `src/app/(auth)`: sign-in, registration, password reset, email verification.
* `src/app/(app)`: the signed-in shell with global navigation (Overview, My Trips, Currency
  Converter, Notifications, Settings) and the trip workspace `trips/[tripId]/…` with Trip Overview,
  Expenses (Overview / Transactions / Settlements / Insights), Smart Itinerary, Food Discovery, Map,
  Group Chat, Analytics, AI Assistant and Members & settings.
* `src/lib/api.ts`: fetch wrapper with in-memory access token, silent refresh and `ApiError`.
* `src/lib/hooks.ts`: `useApi` (load/error/reload), `useInterval` (visibility-aware polling).
* `src/components/ui/*`: design system (buttons, cards, badges, modals, confirm dialogs, form
  fields, notices, empty/error/loading states, toasts). Palette: deep navy, warm cream, soft peach, muted beige.
* `src/components/charts.tsx`: chart kit. Every chart has a tooltip and a table view, a single axis,
  and a validated colour-blind-safe categorical palette.
* `src/lib/chat-socket.ts`: WebSocket hook with backoff; the chat page polls whenever it isn't live.
* `src/lib/map-provider.ts` + `components/map/trip-map.tsx`: Leaflet with OpenStreetMap tiles by default.

## Security

* Short-lived access JWT in memory; refresh token in an httpOnly, SameSite cookie; refresh rotation.
* DRF throttling (auth, invitation-code attempts, anon, user).
* WebSocket auth via the first frame (token never in URLs/logs), membership check, origin validation.
* Uploads are type- and size-checked; receipts are only served to trip members.
* No secrets in the frontend; all integrations are optional and server-side.
