# External integrations

TripWise runs with **no paid services**. The only optional key is a Gemini API key for AI planning
(free tier). Every integration point sits behind a provider abstraction whose default is either a
free/open service or an explicit "not connected" implementation. Nothing fabricates data to fill the gap.

| Area | v1 default | Abstraction | Key needed? |
|---|---|---|---|
| Exchange rates | `sample`: fixed development rates, always labelled SAMPLE in the UI and API | `apps/currencies/providers.py` → `ExchangeRateProvider` | No |
| Map tiles | OpenStreetMap standard tiles via Leaflet | `frontend/src/lib/map-provider.ts` | No |
| Place search / geocoding | `none`: members enter places and coordinates manually | `apps/locations/providers.py` → `PlacesProvider` | No |
| Routing / travel times | None. Travel times are only what members type | Itinerary engine reports unknown travel | No |
| AI | `none` (off). `gemini` enables the day planner, Discover ideas, budget guidance and the assistant | `apps/ai/gemini.py`, `apps/ai/services/`, `apps/ai/registry.py` | Optional `GEMINI_API_KEY` (server only) |
| Email | Console backend unless `EMAIL_HOST` is set | Django email backend | Optional SMTP |
| Sign in with Google | Off unless `GOOGLE_OAUTH_CLIENT_ID` is set | `apps/accounts` (ID token verification) | Optional |
| Realtime | Channels in-memory layer; Redis via `REDIS_URL` | Django Channels | No |

## Exchange rates

* `resolve_rate(base, quote, user)` prefers the user's **manual override**, then a stored **provider**
  rate, then **sample** rates (direct or crossed via USD).
* Expenses keep the rate used at recording time (`exchange_rate`, `rate_source`), so later rate
  changes never rewrite history.
* **Adding a live provider:** implement `ExchangeRateProvider.fetch()` returning a `RateSnapshot`
  (`is_sample=False`), register it in `get_provider()`, set `EXCHANGE_RATE_PROVIDER`, and schedule
  `python manage.py refresh_rates`. Keep the API key in `backend/.env` only.

## Maps and places

* Tiles: set `NEXT_PUBLIC_MAP_TILE_URL` and `NEXT_PUBLIC_MAP_ATTRIBUTION` to switch tile servers.
  For production traffic use a tile provider whose usage policy fits, or self-host; the public
  OpenStreetMap tile servers are not meant for heavy use.
* Lines drawn on the map join itinerary stops in order and are labelled "straight lines, not
  routes". No route is ever presented as verified.
* **Adding place search:** subclass `PlacesProvider` (`search(query, *, near=None, limit=10) -> list[PlaceResult]`),
  `register()` it, and set `PLACES_PROVIDER`. `/api/places/search/` then reports `enabled: true`.
  Places created from a provider are stored with `data_source=EXTERNAL`, while member-entered places
  stay `USER`. The UI labels them differently.

## Food data

Ratings, reviews, opening hours and prices are **never invented**. Members' entries are labelled as
theirs ("Price (your estimate)", "Opening hours (as you found them)"). `verified_rating` and
`verified_source` are read-only and stay empty until a verified provider populates them.

## AI (Gemini)

AI is **off** unless `AI_PROVIDER=gemini` and `GEMINI_API_KEY` are set in `backend/.env`. With it off,
every AI surface says so and points to the manual path; the rest of TripWise is unaffected.

**Principle: Gemini is the intelligence layer, not the source of truth.** It suggests and explains;
TripWise calculates, validates and stores.

### Services (`backend/apps/ai/services/`)

| Service | Module | What Gemini receives | What it returns |
|---|---|---|---|
| ItineraryPlanningService | `planning.py` | The request, preferences (times, pace, budget feel), trip dates/destination, saved places and restaurants, the day's existing stops, other days' titles | A day timeline (`AIDayPlan`): time, activity, kind, place, duration, reason, notes, warnings |
| TravelRecommendationService | `recommendations.py` | Mood/prompt, destination, saved places | Activity ideas with what to check |
| FoodRecommendationService | `food.py` | Prompt, saved restaurants and vote counts | Picks **only from saved restaurants** (ids validated) plus dishes to look for |
| FinancialExplanationService | `finance.py` | Group totals from `trip_summary` (budget, actual, expected, forecast, categories) | Headline, points and tips. No arithmetic: figures are TripWise's |
| TravelAssistantService | `assistant.py` | The last few messages plus `assistant.facts(trip)` (shown to members under "What it's told") | Answer and follow-up questions |

Never sent: emails, member names, individual balances or who owes whom, receipts, other trips' data.

### Guarantees

* **Proposals only.** A plan is a draft. Members keep, skip, edit, reorder or add items, refine it
  ("relax", "minimise backtracking", free text, or one slot), undo, and finally *add accepted items*,
  which go through `itinerary.services.add_stop` with a note saying they were AI-suggested. Saved
  stops are never moved or changed by AI.
* **Validated output.** Gemini is asked for JSON against a `responseSchema`, then the backend
  re-validates every field (times, durations 5–720 min, kinds, place ids must belong to the trip,
  restaurant picks must be saved restaurants). Invalid output → `502 ai_invalid_response`, nothing stored.
* **No invented facts.** The prompt forbids stating opening hours, prices, ratings or travel durations
  as fact; items carry "check …" notes instead. Distances shown in the planner are straight-line km
  computed by TripWise between saved coordinates, labelled as such. Timing warnings (overlaps,
  outside preferred hours) are computed by TripWise.
* **Labelled.** AI content carries an "AI suggestion" / "AI idea" / "AI answer" badge; member-entered
  facts are labelled as such; "(saved place)" marks the group's own places.

### Rate limits and cost control (`apps/ai/gemini.py`)

* Gemini is called **only on explicit actions** (Suggest a plan, Regenerate, refine, Get ideas, Ask,
  Explain our budget). Never on page load, navigation, typing or in the background.
* Responses are cached for `AI_CACHE_HOURS` (identical request → no call); "Regenerate"/"More ideas" bypass it.
* Per-person daily allowance `AI_USER_DAILY_LIMIT` (outages and Google errors don't count against it),
  global `AI_GLOBAL_DAILY_LIMIT` and `AI_GLOBAL_PER_MINUTE` (every attempt counts).
* A second click while a request is in flight → `409 ai_busy` (the UI also disables the buttons).
* Google 429 → `429 ai_rate_limited` and a cooldown of `AI_RATE_LIMIT_COOLDOWN_SECONDS` during which
  Google is not called again. Google 500/503 → one retry after 2 s, then `503` "busy".
* Timeouts (`GEMINI_TIMEOUT_SECONDS`) → `504 ai_timeout`; network failure → `503 ai_unavailable`;
  retired model → `503 ai_model_unavailable`; rejected key → `ai_not_connected`.
* Every call is recorded in `AIUsage` (feature, model, status, tokens, latency, error code), never the prompt text.
* The model is whatever `GEMINI_MODEL` names (default `gemini-3.5-flash-lite`, free tier). TripWise
  never switches models on its own and never enables billing; billing is only controlled in Google AI Studio.
  `gemini-2.5-flash` is retired for new keys and returns 404.

### Key handling

The key lives only in `backend/.env` (git-ignored), is sent in the `x-goog-api-key` header (never in
URLs or logs), and never reaches the frontend: the browser talks only to TripWise's API. Running
`manage.py test` forces AI off so tests can never call Google; Gemini is mocked in `apps/ai/tests/test_gemini.py`.

## Secrets

* Never commit `.env` files, keys, passwords, tokens, certificates, personal data or database files.
  `.gitignore` covers `.env*` (except `.env.example`), media uploads, local databases and test output.
* If a secret is ever committed, treat it as compromised: **rotate it immediately**. Removing it from
  history is not enough on its own.
