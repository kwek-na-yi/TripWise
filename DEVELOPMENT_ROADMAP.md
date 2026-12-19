# Development roadmap

## v1: complete (this build)

Foundation, design system, authentication, global overview, trips and invitations, expenses with
exact splitting, reimbursements and settlements, expense intelligence and analytics, currency
converter, smart itinerary engine, food discovery, map, group chat, notifications, the AI
architecture placeholder, a 152-test backend suite and 12 Playwright journeys. See `BUILD_PROGRESS.md`.

## Next: integration and hardening

1. **Review and merge** the stacked feature branches into `main` through pull requests, in order
   (`feature/project-foundation` → … → `feature/ui-refinement`). Nothing has been merged automatically.
2. **CI:** GitHub Actions running backend tests against a PostgreSQL service, `tsc`, ESLint, and
   Playwright against a composed stack.
3. **Accessibility audit:** screen-reader pass on charts (table views exist), focus management in
   nested modals, colour-contrast check of the dark-on-peach badges.
4. **Email notifications:** opt-in digests for deadlines, reimbursements awaiting confirmation and
   announcements (in-app notifications exist; email delivery does not).
5. **Scheduled jobs:** run `send_deadline_reminders` and `refresh_rates` on a schedule (cron,
   Celery beat or a platform scheduler).
6. **Deployment:** HTTPS reverse proxy (HSTS, WebSocket upgrade), Redis channel layer, object storage
   for media, backups.

## Later: optional integrations (no keys required until chosen)

* **Live exchange rates:** implement `ExchangeRateProvider`; keep SAMPLE labelling as a fallback.
* **Place search / geocoding:** implement `PlacesProvider`; store results as `data_source=EXTERNAL`.
* **Routing:** a provider that returns travel times *with their source*, offered as suggestions the
  itinerary engine re-checks. Never silently fill `travel_minutes`.
* **AI** (only when the project decides to; not Gemini, Claude or OpenAI in v1):
  * `ExpenseAIService`: receipt and message parsing into `ProposedExpense` drafts.
  * `FinancialInsightsAIService`: plain-language explanations of backend analytics.
  * `ItineraryAIService`: stop suggestions and orderings validated by the engine.
  * `RestaurantAIService`: sourced suggestions and vote summaries.
  * `TravelAssistantService`: conversational Q&A over `trip_context()`.
  Each returns proposals that members accept through the normal validated API.

## Ideas backlog

* Offline-friendly PWA for on-the-go expense capture.
* Export trip ledger (CSV/PDF) and settlement summary.
* Recurring/daily allowances and per-person budgets.
* Multi-language UI; locale-aware number and date formats beyond `en-SG`.
* Photo attachments in chat; message reactions.
