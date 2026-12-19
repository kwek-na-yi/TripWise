# API documentation

Base URL: `/api/` (through the Next.js proxy in development: `http://localhost:3000/api/...`;
directly: `http://127.0.0.1:8000/api/...`). All paths end with `/`.

## Conventions

* **Auth:** `Authorization: Bearer <access JWT>` on everything except registration, login, refresh,
  password reset, email verification, invitation previews and `/health/`. The refresh token lives in
  an httpOnly cookie set by login/register and rotated by `/auth/token/refresh/`.
* **Trip scope:** `/trips/<trip_id>/...` endpoints return **404** for non-members. Manager-only
  actions (admins/co-admins) return **403** for members.
* **Money** is sent and returned as **decimal strings** (`"1200.00"`). Totals are computed server-side.
* **Errors:**
  ```json
  {"error": {"code": "validation_error", "message": "Payer: Choose who pays the vendor.", "details": {"payer": ["…"]}}}
  ```
  Business rule codes include `overpayment`, `nothing_owed`, `open_balance`, `last_admin`, `already_member`,
  `invalid_code`, `code_expired`, `order_mismatch`, `locked`, `not_pending`. Split errors are `validation_error`s on `splits`.
* **Throttling:** `429` with `Retry-After` when limits are exceeded (`THROTTLE_*` settings).

## Accounts: `/auth/`

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register/` | `{display_name, email, password, home_currency}` → `{access, user}` + refresh cookie |
| POST | `/auth/login/` | `{email, password}` → `{access, user}` + refresh cookie |
| POST | `/auth/logout/` | Blacklists the refresh token, clears the cookie |
| POST | `/auth/token/refresh/` | Uses the cookie → `{access}` (rotates refresh) |
| GET/PATCH | `/auth/me/` | Profile incl. `home_currency`, avatar (multipart) |
| POST | `/auth/password/change/` · `/auth/password/reset/` · `/auth/password/reset/confirm/` | |
| POST | `/auth/verify-email/` · `/auth/verify-email/resend/` | |
| GET/POST | `/auth/google/` | GET reports whether Google sign-in is configured; POST `{credential}` |

## Currencies: `/currencies/`

| Method | Path | Notes |
|---|---|---|
| GET | `/currencies/` | Active currencies |
| GET | `/currencies/rate/?base=SGD&quote=TWD` | `{rate, source, as_of, is_sample}` (manual override → provider → sample) |
| GET | `/currencies/convert/?amount=100&from=SGD&to=JPY` | Converted amount + rate metadata |
| GET/POST | `/currencies/overrides/` | Your manual rates `{base, quote, rate}` |
| DELETE | `/currencies/overrides/<id>/` | |

## Trips

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/trips/` | Your trips; create (multipart for `cover_image`); creator becomes ADMIN |
| GET/PATCH/PUT/DELETE | `/trips/<id>/` | Edit: managers; delete: admin |
| POST | `/trips/join/` | `{code}`: join with an invitation code |
| GET | `/trips/<id>/members/` · PATCH/DELETE `/trips/<id>/members/<user_id>/` | Change role / remove / leave |
| GET/POST | `/trips/<id>/invitations/` | Email invitations (managers) |
| GET/POST | `/trips/<id>/invitations/code/` | Active 8-character code (30 min) / generate a new one |
| DELETE | `/trips/<id>/invitations/<inv_id>/` | Revoke |
| GET | `/invitations/` | Pending invitations for you |
| GET/POST | `/invitations/<token>/` | Preview / accept an email invitation |
| GET | `/trips/<id>/activity/` | Audit-backed activity feed |

## Places & map

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/trips/<id>/locations/` | Saved places; `latitude`/`longitude` together or not at all. POST returns **409** `duplicate_place` with `details.existing {id, name, address}` when the trip already has the same provider place or the same name within 200 m; send `allow_duplicate: true` to add it anyway (also applies to `POST /restaurants/`) |
| GET | `/trips/<id>/board/` | Discovery Board: `{places, members}`; each place adds `keen` (members), `keen_count`, `i_am_keen`, `comment_count` |
| POST | `/trips/<id>/locations/<loc_id>/keen/` | Toggle “I’m keen”. For a restaurant this is its up-vote. Returns the board place |
| GET/POST | `/trips/<id>/locations/<loc_id>/comments/` | Comments `{body}` (≤1000 chars). Posting notifies the suggester and earlier commenters |
| DELETE | `/trips/<id>/locations/<loc_id>/comments/<comment_id>/` | Author or trip admin/co-admin only |
| GET/PATCH/PUT/DELETE | `/trips/<id>/locations/<loc_id>/` | Includes `visited`, `restaurant_id`, `coordinate_source` (`SEARCH`/`PIN`/`MANUAL`), `approximate`, `provider`, `data_source`, and `days` [{id, index, date, stop_id}] from the itinerary |
| GET | `/trips/<id>/map/status/` | `{search, routing, provider, attribution, route_modes, setup_hint, credits_today, daily_limit, weather, center}`. Never calls a provider |
| GET | `/trips/<id>/places/search/?q=` | Geoapify results `{external_id, name, address, latitude, longitude, category, precise, result_type, area_note}`; `enabled: false` with a setup hint when no key. Errors: `provider_limit` (429), `provider_key_rejected` / `provider_unavailable` (503) |
| POST | `/trips/<id>/map/days/<day_id>/route/` | `{mode: walk\|drive}` → `{available, stop_ids, skipped_stop_ids, distance_m, duration_s, legs[{from_stop, to_stop, distance_m, duration_s}], geometry (MultiLineString), provider, attribution, cached}`; `available: false` with `reason` when not configured or fewer than two located stops |
| POST | `/trips/<id>/map/legs/compare/` | `{from_stop, to_stop, modes?: [walk\|bicycle\|transit\|drive]}` → `{available, options: [{mode, available, distance_m, duration_s, approximate (transit), message}], provider, attribution}`. One Geoapify route per mode (1 credit each, cached); a failing mode is reported on its own; `available: false` with `reason` `not_configured` or `missing_location` |
| GET | `/trips/<id>/weather/` | `{available, location, days[{date, summary, temp_max, temp_min, precip_probability, precip_mm, wet}], fetched_at, attribution, message?}` |
| GET | `/places/search/?q=` | `{enabled, provider, results, message}`; `enabled=false` and no results unless a provider is configured |

## Expenses

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/trips/<id>/expenses/` | Filters: `status` (incl. `OVERDUE`), `category`, `payer`, `participant`, `mine=1`, `search`, `date_from`, `date_to`, `ordering`. Body: `description, category, status, amount, currency, exchange_rate?, payer, split_method, splits[{user, amount?, percentage?}], payment_deadline?, …` |
| GET/PATCH/PUT/DELETE | `/trips/<id>/expenses/<exp_id>/` | Responses include `home_currency` (SGD), `home_rate`, `home_rate_source`, `home_rate_as_of`: the rate into SGD recorded when the expense was created or its currency/rate changed. It is never recalculated later |
| POST | `/trips/<id>/expenses/<exp_id>/status/` | `{status, payer?}` lifecycle transition |
| GET/DELETE | `/trips/<id>/expenses/<exp_id>/receipt/` | Member-only download / remove |
| POST | `/trips/<id>/expenses/parse/` | `{text}` → rule-based draft (never saved) |
| GET/POST | `/trips/<id>/spending-goals/` · PATCH/PUT/DELETE `/…/<goal_id>/` | Category budgets (managers) |

Split validation (server-side): fixed amounts must sum to the amount exactly; percentages to 100;
participants must be members; Decimal largest-remainder allocation for equal and percentage splits.

## Settlements

| Method | Path | Notes |
|---|---|---|
| GET | `/trips/<id>/settlements/` | Pairwise balances, member totals (paid for group vs personal share), suggested transfers, `me` summary |
| GET/POST | `/trips/<id>/reimbursements/` | `{payer, recipient, amount, method, reference?, note?}`. The debtor submitting creates AWAITING_CONFIRMATION; the recipient recording creates CONFIRMED. Overpaying returns `overpayment` |
| GET | `/trips/<id>/reimbursements/<r_id>/` | With confirmation history |
| POST | `/…/<r_id>/confirm/` · `/…/<r_id>/reject/` `{reason?}` · `/…/<r_id>/cancel/` | Recipient confirms/rejects; submitter cancels |

## Analytics

| Method | Path | Notes |
|---|---|---|
| GET | `/trips/<id>/analytics/` | Summary, forecast, categories, daily series, goals, health flags, member contributions, insights, `me` |
| GET | `/overview/` | Cross-trip overview in your home currency, deadlines, activity, invitations, and `next_up` (the next itinerary day's unvisited stops for your current/next trip) |

## Itinerary

| Method | Path | Notes |
|---|---|---|
| GET | `/trips/<id>/itinerary/` | Days (created for every trip date) with stops and engine `issues`. Each stop has `starts_at`/`ends_at` (local date-times at the destination; the end may be on a later date), `end_time` and `ends_on_later_day`. Overnight activities are an `info` issue (`overnight`), not an error; a late night running into the next day's first activity is `critical` (`overnight_clash`) on both days |
| PATCH | `/trips/<id>/itinerary/days/<day_id>/` | `title, notes, day_start` |
| POST | `/…/days/<day_id>/reorder/` | `{order: [stop ids]}` (locked stops keep their position) |
| POST | `/…/days/<day_id>/auto-schedule/` | Returns the day plus `schedule_issues` |
| POST | `/trips/<id>/itinerary/stops/` | `{day, title, kind, location?, start_time?, starts_next_day?, duration_minutes (5–1440), travel_minutes?, travel_mode?, is_locked?, notes?}`. `starts_next_day` puts an after-midnight start (e.g. 00:30) on the night of `day` |
| PATCH/DELETE | `/…/stops/<stop_id>/` | |
| POST | `/…/stops/<stop_id>/move/` | `{day, position}` |

## Food discovery

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/trips/<id>/restaurants/` | Filters: `search, status, category, visited, wishlist, price, ids, ordering` |
| GET/PATCH/PUT/DELETE | `/trips/<id>/restaurants/<r_id>/` | Any member may change `visited`, `notes`, `status` |
| POST | `/…/<r_id>/vote/` | `{value: 1, 0 or -1}` |
| POST/DELETE | `/…/<r_id>/wishlist/` | |
| GET | `/trips/<id>/restaurants/summary/` | Counts by status, top voted |

`verified_rating`/`verified_source` are read-only and empty unless a verified provider supplies them.

## Group chat

| Method | Path | Notes |
|---|---|---|
| GET | `/trips/<id>/chat/messages/?before=<id>` | History, 50 per page, `has_more`, `unread` |
| GET | `/trips/<id>/chat/messages/?after=<id>` | New messages (polling fallback) |
| POST | `/trips/<id>/chat/messages/` | `{body, kind: MESSAGE or ANNOUNCEMENT}` (announcements: managers) |
| PATCH/DELETE | `/trips/<id>/chat/messages/<m_id>/` | Edit own; delete own (managers can moderate) |
| POST | `/trips/<id>/chat/read/` | `{last_id}` |

**WebSocket** `ws://<backend>/ws/trips/<id>/chat/`: send `{"type":"auth","token":"<access>"}`
first (within 10 s), then receive `{"type":"ready"}`, `{"type":"created"|"updated","message":{…}}`.
Send `{"type":"ping"}` to keep alive. Close codes: `4401` unauthenticated, `4403` not a member.

## Notifications

| Method | Path | Notes |
|---|---|---|
| GET | `/notifications/?unread=1&kind=A,B&trip=<id>&before=<id>` | 30 per page, newest first |
| GET | `/notifications/unread-count/` | Also generates due/overdue payment reminders for you |
| PATCH/DELETE | `/notifications/<n_id>/` | `{is_read}` |
| POST | `/notifications/read-all/` | `{trip?}` |

## AI

All AI endpoints are trip-scoped (non-members get 404) and only call Gemini on POST. Errors use the
normal envelope with codes `ai_not_connected`, `ai_rate_limited` (429), `ai_usage_limit` (429),
`ai_busy` (409), `ai_invalid_response` (502), `ai_timeout` (504), `ai_unavailable` / `ai_model_unavailable` (503).

| Method | Path | Notes |
|---|---|---|
| GET | `/trips/<id>/ai/status/` | `{provider, connected, message, services[], usage: {used_today, daily_limit, remaining_today, model}}`. Never calls Gemini |
| GET | `/trips/<id>/ai/context/` | Exactly the trip facts the assistant is sent (no names, emails or balances) |
| POST | `/trips/<id>/ai/trip-plans/` | `{request?, days?: [day_id] (≤5), start_time?, end_time?, pace?, budget?, include_meals?, fresh?}` → `{batch, summary, plans: [AIDayPlan], skipped_days}` (201). One AI request drafts every chosen day; each day is an ordinary draft (`batch` set) that is applied with `/ai/plans/<id>/apply/`. Nothing is added to the itinerary |
| GET/DELETE | `/trips/<id>/ai/trip-plans/<batch>/` | Your drafts from that trip plan / discard the ones still in draft |
| GET/POST | `/trips/<id>/ai/plans/` | GET `?day=` your draft plans. POST `{day, request, start_time?, end_time?, pace?, budget?, include_meals?, fresh?}` → `AIDayPlan` (201). Nothing is added to the itinerary |
| GET/PATCH/DELETE | `/trips/<id>/ai/plans/<p_id>/` | Author only. PATCH `{items}`: keep/skip (`accepted`), edit, reorder or add your own items (no AI). DELETE discards |
| POST | `/…/plans/<p_id>/refine/` | `{instruction, focus?: [ref], fresh?}`. `instruction` may be `relax`, `optimise`, `tighten` or free text; `focus` regenerates just those items. Your own and already-planned items are kept |
| POST | `/…/plans/<p_id>/undo/` | Restore the version before the last refine |
| POST | `/…/plans/<p_id>/apply/` | `{refs?}` → adds accepted AI/your items as stops; `{added: Stop[], day}`. Once only |
| POST | `/trips/<id>/ai/recommend/` | `{kind: activities\|food\|budget, prompt?, fresh?}` → `{kind, result, ai_generated: true}` |
| GET/POST | `/trips/<id>/ai/conversations/` | Your private conversations |
| GET/PATCH/DELETE | `/…/conversations/<c_id>/` | |
| POST | `/…/conversations/<c_id>/messages/` | `{content}` → `{message, reply, follow_ups}`; when AI is off the message is stored `NOT_SENT`; on failure `reply: null` and `error {code, message}` |

**Plan item** fields: `ref, source (ai|user|existing), start_time, end_time, duration_minutes, title,
kind, place_name, place_id, existing_stop_id, reason, notes, warnings[] (from AI), computed[] (TripWise
timing checks), distance_km (straight-line from the previous saved place), accepted`.

## Health

`GET /api/health/` → `{"status": "ok" | "degraded", "database": true, "time": "…"}` (no auth)
