# Build progress

_Last updated: 19 December 2026_

## Status

**v1 feature-complete.** All 25 steps of the build plan are done. The work is on stacked feature
branches and has **not** been merged into `main`; no pull requests have been opened (by request).

| Check | Result |
|---|---|
| Backend tests (`python manage.py test apps`) | **152 passed** |
| Migrations in sync (`makemigrations --check`) | Yes |
| TypeScript (`tsc --noEmit`) and ESLint | Clean |
| Playwright journeys (`npm run test:e2e`) | **12 / 12 passed** |
| Docker images (`docker compose --profile full build`) | Backend and frontend images build (incl. production `next build`) |

## Current branch

`feature/ui-refinement` is the tip and contains everything below. To review the whole build, compare
`main...feature/ui-refinement`.

## Branches (each built on the previous one)

| # | Branch | Scope |
|---|---|---|
| 1 | `feature/project-foundation` | Django/Next.js scaffold, Docker Compose, design system |
| 2 | `feature/authentication` | Auth API and pages |
| 3 | `feature/currency-converter` | Currencies, sample rates, manual overrides, conversion |
| 4 | `feature/trip-management` | Notification service, trips, roles, invitations, workspace pages, saved locations |
| 5 | `feature/expense-management` | Expenses, exact splitting, lifecycle, receipts, parser, transactions UI |
| 6 | `feature/settlements` | Balances, reimbursements, confirmations |
| 7 | `feature/financial-analytics` | Analytics API, expense overview/insights, analytics page, global overview, demo seed |
| 8 | `feature/smart-itinerary` | Itinerary models, deterministic engine, itinerary page |
| 9 | `feature/food-discovery` | Restaurants API, food pages |
| 10 | `feature/map-integration` | Leaflet/OSM map, places-provider abstraction |
| 11 | `feature/group-chat` | Chat API, WebSocket consumer, chat page |
| 12 | `feature/notifications` | Notification centre, deadline reminders |
| 13 | `feature/ai-architecture` | AI interfaces, not-connected assistant |
| 14 | `feature/ui-refinement` | Playwright journeys, fixes, Docker frontend image, documentation |

## Latest commits

Newest first, on `feature/ui-refinement` (the documentation commit that adds this file sits on top):

* `615ae2b` test(e2e): add Playwright journeys and fix issues they found
* `2abad8a` feat(ai): add AI service interfaces and not-connected assistant placeholder
* `e639d8f` feat(notifications): add notification centre and payment deadline reminders
* `c5dd2ba` feat(chat): add group chat page with live updates and polling fallback
* `33391ac` feat(chat): add trip group chat API and WebSocket delivery
* `6a22d02` feat(map): add trip map with OpenStreetMap and provider abstractions
* `1051ce5` feat(food): add food discovery and restaurant details pages
* `35146cf` feat(restaurants): add food discovery API
* `09d89c8` feat(itinerary): add smart itinerary page
* `7ad05c9` feat(itinerary): add itinerary days, stops and deterministic scheduling engine
* `4682cb9` fix(analytics): serialise money as strings, polish chart labels, add demo seed
* `b24ea30` feat(analytics): add expense overview, insights, analytics and global overview pages

## Completed features

- [x] Foundation: Django 5.2/DRF/Channels, Next.js 16/React 19/Tailwind 4, PostgreSQL 16, Docker Compose
- [x] Design system: navy/cream/peach/beige palette; buttons, cards, badges, modals, confirm dialogs, forms, notices, loading/empty/error states, toasts
- [x] Authentication: register, login, logout, JWT refresh rotation, password change/reset, email verification, optional Google sign-in, profile
- [x] Global overview: home-currency totals, next trip, trip cards, deadlines, activity, invitations
- [x] Trip management: create/edit/delete, roles, invitation codes and email invitations, leave/remove, activity
- [x] Trip workspace: navigation for all trip sections, trip overview with finances
- [x] Expenses: statuses incl. derived OVERDUE, receipts, booking details, historical rates, quick-entry parser
- [x] Splitting: equal, fixed and percentage, with Decimal largest-remainder allocation validated on the server
- [x] Reimbursements and settlements: partial/multiple, cash or digital, confirm/reject/cancel, suggested transfers; never counted as spending
- [x] Expense intelligence: Overview / Transactions / Settlements / Insights, category goals, health flags
- [x] Financial analytics: accessible charts with table views, forecast, member contributions (paid for group vs personal share)
- [x] Currency converter: default SGD, sample rates labelled, manual overrides
- [x] Smart itinerary: deterministic engine, never invents travel times, locked stops, auto-schedule, move/reorder
- [x] Food discovery: votes, wishlists, compare, member vs verified data separated, add to itinerary
- [x] Map: OpenStreetMap, category filters, pick-on-map, itinerary order lines labelled as not routes, provider abstraction
- [x] Group chat: WebSockets (JWT in first frame, origin check) with a polling fallback; announcements, edit/delete, unread
- [x] Notifications: centre with filters, mark read/unread/all, deadline reminders (lazy and via command)
- [x] AI Assistant placeholder: five service interfaces, message storage, clearly marked not connected, no fake responses
- [x] Tests: 152 backend tests, 12 Playwright journeys
- [x] Documentation: README, ARCHITECTURE, DATABASE_SCHEMA, API_DOCUMENTATION, DEVELOPMENT_ROADMAP, ENVIRONMENT_SETUP, EXTERNAL_INTEGRATIONS, TESTING, BUILD_PROGRESS

## Bugs found and fixed in the final pass

* Deadline-reminder notifications linked to a non-existent page; they now open the expense in Transactions.
* Overview said invitation codes have 6 characters; they have 8.
* `SegmentedControl` exposed tab semantics without tab panels; it is now an accessible radio group.
* Docker Compose referenced a missing frontend Dockerfile, set build-time Next.js variables only at
  runtime, and lacked `backend` in `ALLOWED_HOSTS` for the proxied API. All three are fixed.

## Remaining tasks

- [ ] Review the branches and open pull requests into `main` (developer decision; not done automatically)
- [ ] CI pipeline (backend tests, typecheck, lint, Playwright)
- [ ] Schedule `send_deadline_reminders` / `refresh_rates` in deployed environments
- [ ] Email delivery for notifications (in-app only today)
- [ ] Optional providers: live exchange rates, place search, routing, AI (see `DEVELOPMENT_ROADMAP.md`)

## Known issues and limitations

* **Exchange rates are SAMPLE data** (fixed, dated 1 Jan 2026) unless you add a manual override.
  They're labelled everywhere, but they are not for real financial decisions.
* **WebSockets connect directly to port 8000** (`NEXT_PUBLIC_WS_URL`), because the Next.js dev proxy
  doesn't forward them. Behind a reverse proxy, route `/ws/` to Daphne. Without a socket, chat polls every 4 s.
* **In-memory channel layer** unless `REDIS_URL` is set, so live chat only spans one backend process.
* **Deadline reminders** are generated when a user opens the app, or when the command runs; there is no email.
* **No place search or routing** (by design in v1); places and travel times are entered by members.
* **Notifications "Mark all as read"** applies to all notifications (or the selected trip), not just the
  current kind filter.
* **OneDrive-synced checkouts** make Next.js slower to start ("waiting for filesystem to settle").
* The e2e suite creates real users and a trip in the development database on each run.

## Environment configuration

* Backend: `backend/.env` from `backend/.env.example` (`DJANGO_SECRET_KEY`, `DATABASE_URL`, optional
  SMTP, `REDIS_URL`, `GOOGLE_OAUTH_CLIENT_ID`; `EXCHANGE_RATE_PROVIDER=sample`, `AI_PROVIDER=none`,
  `PLACES_PROVIDER=none`).
* Frontend: optional `frontend/.env.local` from `frontend/.env.example` (`BACKEND_URL`,
  `NEXT_PUBLIC_WS_URL`, map tile settings).
* Database: `docker compose up -d db` (PostgreSQL 16, `tripwise`/`tripwise`).
* No API keys or paid services are required. See `ENVIRONMENT_SETUP.md`.
