# External integrations

TripWise v1 runs with **no paid services and no API keys**. Every integration point sits behind a
provider abstraction whose default is either a free/open service or an explicit "not connected"
implementation. Nothing fabricates data to fill the gap.

| Area | v1 default | Abstraction | Key needed? |
|---|---|---|---|
| Exchange rates | `sample`: fixed development rates, always labelled SAMPLE in the UI and API | `apps/currencies/providers.py` → `ExchangeRateProvider` | No |
| Map tiles | OpenStreetMap standard tiles via Leaflet | `frontend/src/lib/map-provider.ts` | No |
| Place search / geocoding | `none`: members enter places and coordinates manually | `apps/locations/providers.py` → `PlacesProvider` | No |
| Routing / travel times | None. Travel times are only what members type | Itinerary engine reports unknown travel | No |
| AI | `none`: interfaces only; messages stored as NOT_SENT | `apps/ai/interfaces.py`, `apps/ai/registry.py` | No |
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

## AI

* **No AI is integrated.** The project explicitly excludes Gemini, Claude and OpenAI integration in v1, and
  no paid LLM service is configured.
* Five interfaces define the future work: `ExpenseAIService`, `FinancialInsightsAIService`,
  `ItineraryAIService`, `RestaurantAIService` and `TravelAssistantService`.
* The default registry maps each to a `NotConnected…` implementation that raises `AIUnavailable`;
  tests assert that every method refuses rather than answers.
* **Rules for a future provider:**
  1. Return *proposal* objects (e.g. `ProposedExpense`, `ProposedStop`); members accept them and they
     go through the normal API, serializers and services. AI never writes models or skips validation.
  2. Use `apps/ai/context.trip_context()` for facts; money comes from backend services, never from the model.
  3. Cite sources for factual claims (ratings, hours, prices, travel times) or omit them.
  4. Keep keys server-side (`backend/.env`), add the provider under `apps/ai/providers/`, and register
     it in `registry.PROVIDERS`. No frontend change is needed: the status endpoint drives the UI.

## Secrets

* Never commit `.env` files, keys, passwords, tokens, certificates, personal data or database files.
  `.gitignore` covers `.env*` (except `.env.example`), media uploads, local databases and test output.
* If a secret is ever committed, treat it as compromised: **rotate it immediately**. Removing it from
  history is not enough on its own.
