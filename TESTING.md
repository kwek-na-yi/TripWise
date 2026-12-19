# Testing

| Layer | Tool | Count | Command |
|---|---|---|---|
| Backend unit + API | Django test runner (DRF `APITestCase`, Channels `WebsocketCommunicator`) | 152 | `cd backend && python manage.py test apps` |
| Frontend static checks | TypeScript, ESLint | n/a | `cd frontend && npm run typecheck && npm run lint` |
| End-to-end journeys | Playwright (installed Google Chrome) | 18 | `cd frontend && npm run test:e2e` |

## Backend

Tests live in `backend/apps/<app>/tests/` and use a throwaway PostgreSQL test database (the
`tripwise` role needs `CREATEDB`, which the Docker image grants). Factories are in `apps/core/testing.py`.

| App | Tests | Highlights |
|---|---|---|
| accounts | 17 | Registration, login/refresh rotation, password reset, verification, profile |
| currencies | 11 | Sample vs manual rates, USD crossing, conversion, batch rates |
| trips | 22 | Roles, last-admin protection, invitation codes (30-min expiry, rotation), email invitations, access isolation, activity feed |
| locations | 30 | Travel comparison between two stops (one real route per mode, failures per mode, transit marked approximate, nothing without provider or locations, trip scoping); Coordinate validation; Geoapify search (exact vs approximate results, no invented coordinates, cache, key never returned, friendly 401/429/500, daily cap counted in credits incl. route waypoint pairs and long-route surcharge); coordinate provenance; places follow itinerary stop changes; routes in stop order, cached, never estimated; Open-Meteo forecast, rain flag, 16-day window, failures; map starting point; trip scoping. All with the network mocked; Discovery Board: duplicates by provider id or same name within 200 m (also for restaurants), `allow_duplicate`, keen toggles per member, restaurant keen = up-vote, comments notify the suggester, author/admin delete, outsiders get 404 |
| expenses | 34 | Exact Decimal splits (equal, fixed, percentage, remainders), lifecycle, overdue, receipts, parser, goals, historical SGD rate recorded once and never recalculated |
| settlements | 12 | Netting, partial and multiple payments, confirm/reject/cancel, overpayment, reimbursements ≠ spending |
| analytics | 9 | Budget/forecast before, during and after a trip, insights never naming a "biggest spender", dashboard "next up" never shows another trip |
| itinerary | 16 | Conflicts, unknown travel time, packed days, clusters, locked stops, auto-schedule; overnight stops with real start/end dates, after-midnight starts, clashes with the next morning flagged on both days |
| restaurants | 7 | Votes, wishlists, filters, collaborative fields, no invented ratings |
| chat | 8 | Pagination/polling, edit/delete permissions, announcements, a real WebSocket round-trip, origin and token checks |
| notifications | 11 | Isolation, read state, pagination, deadline reminders (idempotent, moved deadlines) |
| ai | 32 | Gemini mocked (tests can never reach Google): multi-day trip plans (one call, one draft per day in date order, unknown dates ignored, each saved place once across and within days, existing stops kept, limit of 5 days, other trips' days refused, private batches, apply per day, discard), internal ids stripped from AI text, validated plans, cache, invalid output rejected, 429 cooldown, one retry on 503, timeouts, per-user limit, duplicate-click guard, keep/skip/edit/apply only accepted items, refine + undo, private and trip-scoped plans, no other trip's data or personal data in prompts, food picks limited to saved restaurants |
| core | 22 | Public media: covers/avatars served with DEBUG off, receipts and path traversal (incl. encoded) refused; Decimal quantisation and exact allocation (remainders, many small parts); emails: HTML + plain text for verification, reset, invitation and password-changed, escaping, SMTP failures never break requests or leak addresses/server replies/passwords, `email_test` dry run, samples only, preview |

Useful variants:

```bash
python manage.py test apps.settlements -v 2       # one app
python manage.py makemigrations --check --dry-run # migrations in sync
python manage.py check --deploy                   # with DJANGO_DEBUG=false
```

Frontend unit tests (`npm run test:unit`) cover the currency display rules, including SGD-first mode
(historical rate first, reference rate otherwise, original amount when no rate exists).

**Total: 230 backend tests.**

## End-to-end (Playwright)

`frontend/e2e/journeys.spec.ts` runs the core journeys **in order** against one fresh trip, with
two users in separate browser contexts:

1. Register → 2. Log in → 3. Create trip (SGD) → 4. Generate invitation code → 5. Second user joins
with the code → 6. Add an equally split expense (review → confirm) → 7. Fixed split, including a
mismatched split that is blocked → 8. Member pays back part of what they owe → 9. Recipient confirms
(balance becomes partially paid) → 10. Add itinerary stops (unknown travel time is flagged, never
guessed) → 10b. AI day planner and Discover open on request and make **no AI calls** until a button
is pressed → 10c. Map: zoom/pan, drop a pin, confirm, add to Day 1, see it as stop 4, category filter,
same data on the itinerary, no provider calls without a key → 10d. Map on a 390 px phone: list/map
toggle and large (≥36 px) controls → 11. Save and vote on a restaurant → 11b. Group board → 11c. AI trip planner (mocked) → 12. Analytics totals exclude reimbursements → 13. Accessibility: axe-core (WCAG 2.1 A/AA) finds no violations on nine main pages at desktop and 390 px phone widths, and nothing on the phone sticks out past the screen edge.

### Running

1. Start PostgreSQL, the backend (`python manage.py runserver`) and the frontend (`npm run dev`).
2. `cd frontend && npm run test:e2e`.
   * Uses the locally installed Google Chrome (`channel: "chrome"`). To use Playwright's bundled
     Chromium instead: `npx playwright install chromium` and `PW_CHANNEL=chromium npm run test:e2e`.
   * `E2E_BASE_URL` points the suite at another frontend URL.
3. On failure, see `frontend/playwright-report/` and `frontend/test-results/` (traces and screenshots;
   both are git-ignored). `npx playwright show-trace <trace.zip>` replays a failure.

Each run registers two new users (`e2e-…@example.test`) and one trip in the **development** database.
Registration and login are throttled (`THROTTLE_AUTH`, 20/min by default), so avoid looping the
suite rapidly or raise the limit locally.

## Manual checks worth doing before a release

* Two browsers in the same trip: chat shows "Live" and messages appear instantly; stop Daphne and
  confirm the page falls back to polling and recovers.
* Overview converts personal totals into your home currency and labels sample rates.
* Map: pick a place on the map, then toggle the itinerary overlay (straight-line disclaimer shown).
* Keyboard-only pass through modals, confirm dialogs and the expense form.
