# External integrations

TripWise runs with **no paid services**. The only optional key is a Gemini API key for AI planning
(free tier). Every integration point sits behind a provider abstraction whose default is either a
free/open service or an explicit "not connected" implementation. Nothing fabricates data to fill the gap.

| Area | v1 default | Abstraction | Key needed? |
|---|---|---|---|
| Exchange rates | `sample`: fixed development rates, always labelled SAMPLE in the UI and API | `apps/currencies/providers.py` → `ExchangeRateProvider` | No |
| Map rendering | MapLibre GL with OpenStreetMap raster tiles; optional Geoapify vector style | `frontend/src/lib/map-provider.ts`, `components/map/trip-map.tsx` | Optional browser key, domain-restricted |
| Place search / geocoding | Geoapify when `GEOAPIFY_API_KEY` is set; otherwise pin or type coordinates | `apps/locations/providers.py`, `apps/locations/geoapify.py` | Optional `GEOAPIFY_API_KEY` (server only) |
| Routing | Geoapify walk/drive day routes and walk/cycle/transit/drive comparisons between two stops, on request when the key is set; otherwise order lines only | `apps/locations/geoapify.route()` | Same key |
| Weather | Open-Meteo daily forecast (keyless, non-commercial) | `apps/locations/weather.py` | No |
| AI | `none` (off). `gemini` enables the day planner, Discover ideas, budget guidance and the assistant | `apps/ai/gemini.py`, `apps/ai/services/`, `apps/ai/registry.py` | Optional `GEMINI_API_KEY` (server only) |
| Email | Console backend unless SMTP host, user and password are set | `apps/core/email.py`: branded HTML + plain-text templates, never raises, log-safe errors | Optional SMTP (e.g. Gmail with an App Password) |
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

## Maps, places and routes

**Rendering.** MapLibre GL JS (pan, zoom, rotate, current location with browser permission, scale,
clustering, numbered day stops). The default style uses OpenStreetMap's public raster tiles, with
attribution; they are not meant for heavy production traffic. For production, set
`NEXT_PUBLIC_GEOAPIFY_MAP_KEY` to a **separate, domain-restricted** Geoapify key (tiles are requested
by the browser, so this key is visible) or point `NEXT_PUBLIC_MAP_STYLE_URL` at another style.

**Geoapify (search and routing).** Free plan (checked December 2026): 3,000 credits/day, up to 5
requests/second, no card. A geocoding search costs 1 credit; a route costs 1 credit per pair of
waypoints (stops − 1) plus 1 per 500 km of route length. Geoapify's pricing FAQ allows production use
of the free plan within these limits; its terms add "with some limitations", so confirm with Geoapify
before a commercial launch. Attribution is mandatory: a "Powered by Geoapify" link and © OpenStreetMap
contributors, shown under search results, under routes and in the map's attribution control. Set `GEOAPIFY_API_KEY` in `backend/.env`; the browser never sees it.

* Search: `GET /api/trips/<id>/places/search/?q=` runs only when someone presses Search. It is biased
  towards the trip's saved places and cached for 7 days. Results without coordinates are dropped.
  Results that are an area (street, district, city) are flagged `precise: false` with a note, and the
  confirm step asks the member to drag the pin to the exact spot. Saved places record that as
  `approximate`.
* Routes: `POST /api/trips/<id>/map/days/<day>/route/` with `walk` or `drive` runs only when someone
  asks, through the day's located stops in itinerary order (up to 25), and is cached for 7 days.
  Distances and times are Geoapify's.
* Comparing ways to travel: `POST /api/trips/<id>/map/legs/compare/` asks Geoapify for a two-point route
  per mode (walk, bicycle, transit, drive): 1 credit each, cached for 7 days, only when someone opens
  “Compare ways to get here”. Geoapify's `transit` uses official GTFS feeds where they exist and an
  approximation elsewhere, and takes no departure time, so TripWise labels it **Approximate** and tells
  people to check local timetables. The walking-pace setting (relaxed ×1.25, brisk ×0.85) scales only the
  walking time and is labelled as an adjustment. Nothing is estimated without the provider.
* Limits and failures: TripWise caps its own use at `GEOAPIFY_DAILY_LIMIT` **credits** per rolling 24
  hours, counting each route's waypoint pairs (and long-route surcharge) the way Geoapify bills them.
  A call that would exceed the cap is refused before it is sent. A rejected key, 429, timeout or outage
  gives a friendly message, and pinning still works. Calls are logged in `ProviderCall` (provider,
  kind, credits, status); keys and URLs are never stored or logged. Cached results cost nothing.

**Without a key.** Search is visibly disabled with setup instructions. Members drop a pin or type
coordinates. Day views connect stops with a dashed line labelled as order only, with no travel times.

**Provenance.** Each place records `coordinate_source`: `SEARCH` (picked from results, stored exactly
as returned), `PIN` (placed or dragged on the map) or `MANUAL` (typed in). Only `SEARCH` places count as
`data_source=EXTERNAL`; a place claiming `SEARCH` without a provider id is stored as `MANUAL`. The
place card shows where the coordinates came from. City-centre coordinates are never used as an exact location.

## Weather (Open-Meteo)

Keyless and free for non-commercial use (fewer than 10,000 calls/day, 5,000/hour, 600/minute), with
data under CC BY 4.0; a "Weather data by Open-Meteo.com" link is shown next to the forecast.
`GET /api/trips/<id>/weather/` returns daily forecasts for trip dates within 16 days, for the centre of
the saved places (or the destination, via Open-Meteo's geocoder). Results are cached for 3 hours, so
page views read the cache. Days with a 60%+ chance of rain are flagged, and the itinerary suggests indoor
alternatives. Attribution and update time are shown. Commercial use needs Open-Meteo's paid API: set
`WEATHER_PROVIDER=none` or switch providers in `weather.py`.

## Place photos (Wikipedia and Wikimedia Commons)

Free and keyless. `apps/locations/photos.py` attaches a photo to a saved place only when:

1. the place has exact coordinates (approximate area centres are skipped);
2. an English Wikipedia article lies within 600 m (`list=geosearch`);
3. the article's title matches the place's name (`names_match`; "Raohe Night Market" matches
   "Raohe Street Night Market", "Shilin Night Market" does not match "Shilin District");
4. the image is the article's Wikidata "image" (P18), or else its lead image, and is a photograph
   (SVGs and logo/map/flag files are skipped);
5. the file is on Wikimedia Commons (freely licensed). Local, possibly non-free files are rejected.

The author, licence and links to the file page and article are stored with the place and shown
on every photo, as the licences require. Lookups happen only for places never checked: the board and
food pages ask the server (`POST /api/trips/{id}/locations/photos/`, six places per call), and
results are cached for 30 days. Changing a place's name or position clears its photo so it is
looked up again. Calls are logged in `ProviderCall` under `wikimedia` and capped by
`WIKIMEDIA_DAILY_LIMIT` (default 600 per 24 h). Wikimedia asks clients to identify themselves:
set `PROVIDER_USER_AGENT` (e.g. `TripWise/1.0 (https://your-domain; ops@your-domain)`) in production.

Restaurants that are not notable enough for Wikipedia simply have no photo. Nothing is substituted.

**Trip covers.** A trip without an uploaded cover gets a photo of its destination: the first part of
`destination` ("Taipei" from "Taipei, Taiwan") is geocoded with Open-Meteo, its Wikipedia article is
fetched by title, and the photo is accepted only if the article's coordinates are within 30 km of the
geocoded point (so "Paris, Texas" never shows Paris, France; disambiguation pages have no coordinates).
Pages call `POST /api/trips/cover-photos/` (three of the user's unchecked trips per call). Changing the
destination clears the photo. Credits are shown on the cover.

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
