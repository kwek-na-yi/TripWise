# Build progress

_Last updated: 21 December 2026_

## Status (source of truth for resuming)

`main` contains everything merged so far. Work continues one feature branch and pull request at a time.

| PR | Branch | Scope | State |
|---|---|---|---|
| #1 | `feature/smart-travel-experience` | Map, Geoapify, weather, AI planning (phase 3 below) | Merged |
| #2 | `feature/email-smtp` | Gmail SMTP email and branded templates | Merged |
| #3 | `feature/natural-time-overnight` | Natural time entry ("7pm", "12:30am"), overnight stops with real dates, clash detection across midnight | Merged |
| #4 | `feature/discovery-board` | Group board: suggestions, keen votes, comments, duplicate detection | Merged |
| #5 | `feature/ai-trip-planner` | Plan up to 5 days in one Gemini request from the board; review and add per item | Merged |
| #6 | `feature/itinerary-map-split` | Day map beside the itinerary, marker/stop highlighting, `/map?day=` links, 12-hour times everywhere | Merged |
| #7 | `feature/transport-compare` | Compare walk, cycle, public transport and drive between two stops (Geoapify), walking pace, save as travel time | Merged |
| #8 | `feature/deployment-ready` | DEPLOYMENT.md (Vercel + backend container + PostgreSQL); covers/avatars served without DEBUG (traversal-safe), WhiteNoise for admin static, `$PORT`, env HSTS/SSL redirect | Merged |
| #9 | `feature/accessibility-mobile` | axe-core sweep to zero WCAG 2.1 A/AA violations (muted/success/warning text contrast, progress bar names, label/name mismatches, chart label contrast, map attribution underline); phone stop cards use the full width; e2e journey 13 guards it | Merged |
| #10 | `feature/navigation-simplification` | Plain-language money (four figures, one currency, flags phrased client-side), folded activity feeds, "Home" vs trip "Overview", no sideways scrolling on phones, trip sections in the phone bottom bar, Plan / Map switch on the itinerary | Merged |
| #11 | `feature/place-photos` | Real, freely licensed photos of saved places (Wikipedia/Wikidata/Commons), matched by coordinates and name, with credit and licence; Wikipedia links; placeholders otherwise | Merged |
| #12 | `feature/visual-trips` | Destination photo for trips without an uploaded cover (article by name, accepted only within 30 km of the geocoded destination), credited on Home, My Trips and the trip overview; place thumbnails on itinerary stops | Merged |
| #13 | `feature/easier-trip-setup` | Create-trip form: name, destination, dates and optional budget up front; local currency detected from the destination (keyless geocoding + ISO country currency); other settings under More options. "Get your trip ready" checklist on new trips; "Welcome" for new accounts | Merged |
| #14 | `feature/map-place-details` | Map: place photos in the list and the selected-place panel, Wikipedia link, photo lookup from the map page | Merged |
| #15 | `feature/settle-up-focus` | Settle up: your own balances first, other members' debts folded under "Between other members" | Merged |
| #16 | `feature/account-security` | Accounts: UUID public IDs, Google first-visit name prompt, Google pre-hijack protection, 1-hour single-use reset links, sign-out everywhere after reset/change, per-account login lockout and reset-email limit, reset sent off-request (no timing leak), honest email-failure reporting (register, resend, invites), TripWise AI email branding with the app's font stack | Merged |
| #17 | `feature/ai-to-itinerary` | AI ideas linked to real places (Geoapify/OSM: name, address, coordinates, provider ID; name + precision + distance checked, never guessed); one-click Add to board / Add to day / View on map, idempotent; AI plans may name well-known public places, which are verified and pinned on apply, others reported; preview explains what adding does | Merged |
| #18 | `fix/polish-round-1` | Ask TripWise: chat first on phones, compact shortcuts, labelled New, "Ask now" for questions saved while AI was off, thinking indicator; notifications: icon actions so text gets the width, grouped money (1,000.00 TWD) in new messages; board: slim photo placeholder on phones | Merged |
| #19 | `perf/fewer-requests` | Identical in-flight GETs share one request (about 40% fewer API calls per page); trips expose `destination_photo_checked`, so the cover lookup stops posting on every visit | Merged |
| #20 | `fix/empty-trip-states` | New trips: one clear starting point on Expenses and Settle up instead of a page of zeros; empty itinerary days drop the duplicate AI card and empty stats; Food hides filters until something is saved; board offers Get ideas; proper plurals; goal example in the trip currency | Merged |
| #22 | `fix/phone-rows` | Phones: expense rows show full titles (two lines) and payer names, with the sharing count beside the status; member rows put role and a labelled Remove on their own line; desktop role menus line up | Merged |
| #23 | `fix/settle-phone` | Settle up on phones: member balances as a stacked list (the table overflowed), pair names no longer truncated by the status badge, stat tiles in a 2×2 grid | Merged |
| #24 | `fix/home-and-food-phone` | Home: converted cross-trip totals marked ≈ (server flags `personal.converted`); hero card grows with its content so the status badge never hides under the photo credit. Food on phones: no empty photo blocks, filters in one row, names wrap to two lines | Merged |
| #25 | `fix/phone-forms` | Forms on phones: amount and currency side by side, start and end dates side by side; payment deadline hidden once an expense is paid; "currency SGD" instead of "currencies SGD and SGD" | Merged |
| #26 | `fix/offline-session` | A server outage no longer signs people out: session refresh tells "signed out" from "unreachable"; the app shows a "Can't reach TripWise" screen that retries on its own; e2e journey 14 covers it | Merged |
| #27 | `perf/one-trip-session-restore` | Page loads restore the session in one request: token refresh returns the user, so the app shell and skeletons appear one round trip sooner | Merged |
| #28 | `fix/shorten-trip-warning` | Editing trip dates warns when planned activities would fall outside them (how many, which dates), and says they are kept and flagged rather than deleted | Merged |
| #29 | `feature/chat-badge-and-reminders` | Unread chat badge on the trip's Group nav (desktop and phone), cleared on opening chat; `GET chat/read/` returns the count. Deadline reminders name the date ("Payment due Sun 20 Dec") instead of "tomorrow", which went stale; notification bell refreshes on returning to the tab | Merged |
| #30 | `fix/google-signin-and-test-mail` | Sign in with Google now lands on Home (it set the user but not the signed-in state, so the app bounced back to /login); Google's script loads once; e2e journey 15. Real SMTP skips reserved test/demo domains (.test, .local, example.com…), ending bounce emails from test runs | Merged |
| #31 | `feature/multi-day-activities` | Activities up to 3 days long (overnight trains, two-night stays) with an "Ends on" date; later days show a "continues from …" row instead of a duplicate, and clashes with it are flagged on both days; cards show the real end date; stays don't make a day "packed"; "today" uses the local date | Merged |
| #32 | `feature/smarter-day-planning` | Plan a day from picked Discovery Board places (only these / these plus ideas); opening hours from OpenStreetMap via Geoapify place details, checked per visit ("could not be verified" otherwise); travel between stops from Geoapify (walk, public transport with the provider's own line names, approximate) with steps and a directions link; a "may not fit" panel with reasons and one-click fixes; one automatic repair pass with the verified figures; applied stops carry travel time, mode and hours. Transit falls back to approximated transit (fixes Compare in Taipei) | Merged |
| #33 | `feature/sgd-first-live-rates` | Live daily exchange rates (open.er-api.com, free, no key, attributed; refreshed at most every 12 h, retried at most hourly; sample table only as a flagged fallback); Analytics follows the SGD-first toggle (trip totals at today's rate, marked ≈, server sentences converted too) | Merged |
| #34 | `feature/daily-spending` | Daily spending per itinerary day: members' own per-person estimates on activities (never filled in by the app or AI) beside paid/pending expenses recorded that date, by category; stops without an estimate listed, not guessed; links to that day's transactions (`?date=` filter with a removable chip) | Merged |
| #35 | `feature/expenses-group-balances` | Expenses overview: "Who paid, who owes" table (paid for group / share / balance after settlements per member, you marked); phone layout stacks paid and share under the name, no sideways scroll (axe-clean) | Merged |
| #36 | `feature/map-next-stop` | Itinerary ↔ map: picking a stop shows the next stop with a place (straight-line distance, labelled), "Compare ways to get there" (real Geoapify options, on request only) and a directions link; the map column stays in view on desktop while the plan scrolls | Merged |
| #37 | `chore/deploy-audit` | Deployment audit: frontend image now receives the map env vars it actually reads; backend Compose health check (in-container, `/api/health/`) and frontend waits for a healthy backend; `/api/health/` answers 503 when the DB is down; DEPLOYMENT.md gains status (not deployed), exchange rates, hosting options, volume safety. Backend image verified on a scratch DB | Merged |
| #38 | `feature/expense-form-redesign` | Expense form redesign: amount first (large, with trip/SGD equivalent live), one-tap "Paid by" faces, Paid / Still to pay / Planned, split with Everyone/Only me, optional details folded away, quick entry tucked behind a link; the Review screen is replaced by a live one-sentence summary above a single save button (validation still blocks bad splits). axe-clean in every split mode on desktop and phone; new e2e for editing | Merged |
| #39 | `fix/settle-plan-follows-pairs` | Bug: "Simplest way to settle" was built from net balances and could tell someone to pay a person they owe nothing, a payment the app refuses (overpayment). Replaced by "Everything left to settle": the open pair payments, each recordable as listed (test proves each is accepted). Member balances use the stacked list at every width (the desktop table's amounts ran together) | Merged |
| #40 | `fix/trip-summary-upcoming` | Trip summary said "No plans yet" mid-trip when only the remaining days were empty; now "Nothing planned for today / Nothing more planned" with the count of planned activities and "Plan Day N with AI" opening that day. Itinerary honours `?day=<id>` | Merged |
| #41 | `fix/home-upcoming` | Same honesty on Home: overview returns `itinerary_summary` (activities planned, first open date from today, walking dates since day rows are lazy); card says "Nothing planned for today" with a "Plan Day N" link to that day. Stale "sample rates" note on Home's money card corrected | Merged |
| #42 | `polish/board-cards` | Board: phones drop the icon-only placeholder band on cards without a photo (the icon already sits beside the name); "Day N" badges open that day in the itinerary | Merged |
| #43 | `fix/stale-deadline-reminders` | Bug: "Payment overdue" reminders stayed (unread) after the expense was paid. Paying, moving back to planned, rescheduling or deleting an expense now removes its out-of-date reminders, and the lazy reminder check tidies any left from before | Merged |
| #44 | `feature/money-in-text` | SGD-first reaches server-written text: notifications and activity feeds show amounts like "1,200.00 TWD" through the usual Money display (SGD in SGD mode, original in the tooltip; local mode unchanged). Only known currency codes are matched (unit-tested) | Merged |
| #45 | `polish/itinerary-travel-notes` | Itinerary: the "travel time isn't set, timing assumes 0 minutes" note was repeated on every card (the connector already says it); now one quiet line per day. Day 2 on a phone is ~450px shorter | Merged |
| #46 | `fix/insights-sgd-first` | Insights mixed NT$ and S$ in SGD mode (hints, goals, categories, charts, insight sentences). The Analytics conversion became a shared `useAnalyticsDisplay` hook used by both pages; the goal editor keeps raw trip-currency targets so saving never stores an SGD number as TWD | Merged |
| #47 | `polish/not-found-and-error` | Branded 404 ("This page isn't on the map", Home / My trips) instead of Next's bare default; in-app error boundary keeps the navigation and offers Try again / Go home (verified with a temporary crashing page) | Merged |
| #48 | `fix/google-button-phone-width` | Login/register scrolled sideways on phones: Google's button was drawn at a fixed 360px inside a 342px column. It now fits the column (200–360px); no overflow at 320/390, desktop unchanged | Merged |
| #49 | `fix/manage-roles-320` | A sideways-overflow sweep of all 20 signed-in pages at 320px found one: Members' role select + Remove ran 20px off-screen. The select now flexes (max 144px) and Remove is icon-only below 360px (it keeps its aria-label); all 20 pages fit | Merged |
| #50 | `fix/trip-dates-320` | Dialog sweep at 320px (7 dialogs, none overflow): Create/Edit trip start and end dates now stack below 360px, where "dd/mm/yyyy" ran under the calendar icon. 360px and up unchanged | Merged |
| #51 | `polish/payment-dialog-sgd` | Record/send payment dialog: the card said "≈S$399.15 remaining" but the dialog only "Outstanding: NT$10,153.43". It now adds the SGD guide (≈S$399.15) and, for partial amounts, "This payment is about S$199.58". Payments are still recorded in the trip currency | Merged |
| #52 | `fix/sample-rate-yields-to-live` | One booking, two SGD figures: rows used the expense's stored SAMPLE rate (seed/offline placeholder, ≈S$200.37) while totals used today's live rate (≈S$188.70). A stored sample rate now gives way to a live rate when one is known; real stored rates (provider/manual) still win. Unit-tested | Merged |
| #53 | `polish/board-filters-tablet` | Tablet sweep (768px): board filters were cut off ("Things to") with the counts squeezed beside them, so the counts and sort now get their own line below xl. Page headers: the title keeps at least 16rem and takes spare room, so actions sit in one row when they fit and wrap tidily when they don't (no more narrow stacked buttons). No overflow at 640/768/1024 on 13 pages | Merged |
| #54 | `fix/axe-sweep` | axe on all 20 signed-in pages (desktop + phone): danger text 4.47:1 on its pale badge → darkened to #bb3b37 (4.8:1); amounts inside notification/activity rows were focusable buttons nested in a clickable row (from #44) → `Money interactive={false}`; category-bar segments and the unread dot had aria-labels without roles. The e2e axe test now scans 17 pages (was 9) at both widths | Merged |
| #55 | `polish/ai-stop-badge` | AI-added stops repeated "Suggested by TripWise AI. Check opening hours, prices and travel times before you go." in every card's notes; cards now show the existing "AI suggestion" badge (its tooltip keeps the caution) and the stored notes are untouched (`splitAiNote`, unit-tested). Stop photos get a tinted background while they lazy-load instead of a white box. axe: 12 dialogs clean | Merged |
| #56 | `feature/use-profile-timezone` | The Settings time zone was saved but used nowhere. Timestamps (chat, payment history, "as of", weather/hours checks), the greeting and "today" now follow it; calendar dates never shift. The server rejects zones that aren't real IANA zones, and `tzdata` is pinned so slim Linux images have the data. Verified live: Tokyo moves chat times +1h and back | Merged |
| #57 | `fix/profile-privacy-copy` | Profile said phone was "visible to members of your trips" and the page was "how other travellers see you", but phone and bio are only ever returned to their owner. Copy now says what is true: name, photo and email are what members see; phone and bio are private. (Not starting to share phone numbers; that's a product/privacy decision.) | Merged |
| #58 | `fix/analytics-double-conversion` | Analytics in SGD mode said "≈S$4.03 left of a ≈S$123.63 budget" (real: S$102.46 of S$3,144.96): the converted data still said TWD, so the budget meter converted it again; Insights' health flags (since #46) likewise. Converted analytics now carry the home currency, and the meter/flags mark them ≈. All four money pages agree; TWD view unchanged | Merged |
| #59 | `test/sgd-first-e2e` | New e2e spec: a TWD trip must show the same SGD "left in the budget" on Expenses and Analytics, at a plausible TWD→SGD rate (catches double conversion; verified it fails without #58's fix: "≈≈S$72.64" vs "≈S$1,847.66"), and the TWD view stays exact. Live rates, so it asserts agreement, not amounts. Playwright now 25 tests | Merged |
| #61 | `polish/wishlist-bookmark-icon` | The heart meant "I'm keen" (group vote) on the board and planner but "my wishlist" on Food, one tab apart. The food wishlist now uses a bookmark; labels unchanged. Restaurant detail page checked: axe clean, no overflow at 390/1280 | Merged |
| #62 | `fix/day-strip-reveal-active` | Opening the itinerary at a later day ("Plan Day 5" from Home, `?day=`) on a phone left Days 1–4 in the strip and the selected day off-screen. The strip now scrolls itself (not the page) to keep the selected day visible | Merged |
| #63 | `fix/strips-reveal-selection` | The same off-screen selection in every scrolling strip on phones (e.g. on Analytics the tabs showed "Summary … Insights A"). One shared `revealInStrip` ref now keeps the selection visible in: trip section tabs, page tabs, segmented controls, itinerary days, map day chips, transaction status filters and the expense category chips. Only the strip scrolls, never the page | Merged |
| #64 | `fix/drawer-keyboard` | Phone menu drawer: opening left focus on the menu button, Tab walked into the page behind the overlay, and Escape dropped focus. The Modal's focus handling is now a shared `useFocusTrap` hook used by the drawer too (focus in, Tab contained, Esc closes, focus back to the menu button). Also the bottom-nav chat dot's aria-label → screen-reader text. Console sweep of 22 pages: no app errors | Merged |
| #65 | `fix/menu-keyboard` | The three `role="menu"` popups (stop "…", chat message actions, account) didn't behave as menus: focus stayed on the button, arrows did nothing, Escape didn't close the stop menu. Shared `useMenuKeyboard`: focus first item, ↑/↓/Home/End, Escape closes and refocuses the button (only the menu, not a surrounding drawer), Tab closes. Buttons gain `aria-haspopup`; the stop menu's invisible focusable "Close menu" overlay became a non-focusable backdrop | Merged |
| #66 | `fix/arrow-keys-tabs-radios` | Tab strips (itinerary days, map days) and radio groups (segmented controls, SGD/local toggle, map view, AM/PM, expense category and payer) used tab/radio roles without their keys. Shared `rovingKeyDown`: ←/→ (↑/↓ in radio groups) move and select, Home/End jump; groups that always have a selection are one Tab stop (`rovingTabIndex`). ↑/↓ on day tabs still scroll the page | Merged |
| #67 | `fix/reduced-motion-scroll` | CSS animations already honoured reduced motion (and MapLibre camera moves do by default), but the itinerary's two smooth scrolls (jump to a stop from a clash or the map) ignored it; they now jump instantly when reduced motion is on | Merged |
| #68 | `fix/amount-input-cleaning` | Money inputs dropped commas, so "12,50" from a decimal-comma phone keyboard became 1250 (100× too much); "1.2.3" and "10.555" got past the form. New tested `cleanAmount` (lib/amount-input.ts) used by all 10 numeric inputs: decimal comma → point as typed, pasted thousands commas removed, one point, decimals/whole digits capped to what the backend stores (money 2/12, rates 10/10, percentages 3/3). Backend amount validation probed and already sound | Merged |
| #69 | `docs/test-counts-2` | Verification table: frontend unit tests 34 → 42 | Merged |
| #70 | `fix/chat-socket-cleanup` | Leaving a trip page while its live-chat socket was still connecting closed it mid-handshake, logging "WebSocket is closed before the connection is established" (on every dev remount). Cleanup now detaches the handlers and, if still connecting, closes the socket as soon as it opens | Merged |
| #71 | `chore/vercel-gitignore` | Frontend deployed to Vercel (project `tripwise`, https://tripwise-delta-eight.vercel.app; backend not hosted yet). `.vercel` is ignored; the CLI's extra `.env*` line was dropped because it overrode the `!.env.example` exception | Merged |
| #72 | `polish/balance-column` | Expenses → "Who paid, who owes": on desktop "owes ≈S$522.00" wrapped mid-phrase while "gets ≈S$867.82" fit, so rows had different shapes. Every balance now shows a small owes/gets label above an unbreakable amount, as phones already did. Page sweep (21 pages × desktop/phone, demo trip): no console errors, failed requests or overflow | Merged |
| #73 | `polish/day-settings-button` | Itinerary day header: "Day settings" was a bare ghost button beside the outlined "Auto-schedule", so it read as a label. It is now an outlined button with a sliders icon, a matching pair on desktop and phone | Merged |
| #74 | `polish/hero-budget-copy` | Home hero budget line read "Heading ≈S$479.36 over the … budget"; now "On course to go ≈S$479.36 over the … budget", which says it is a forecast | Merged |
| #75 | `polish/food-filter-bar` | Food Discovery filters wrapped at laptop width ("Most votes" alone on a second line under the search). Tabs now sit on their own row (side by side only from 2xl), the search stretches and the three selects keep their size, so the filter row never wraps at 820/1280/1600 px; phones unchanged. The tab group also gains its missing accessible name | Merged |
| #76 | `polish/saved-place-chips` | Discover → "Your saved places" chips were plain labels. Each is now a pin-marked link that opens the map with that place selected (`?focus=`), and past 16 places a "+N more on the map" link says the list is cut short. Board photos verified to load once scrolled (lazy) | Merged |
| #77 | `polish/ask-label-phone` | Trip header on phones: "Ask TripWise" shrank to a bare sparkle icon beside the currency toggle, with nothing saying what it does. Phones now show "Ask AI" (there is room); larger screens keep "Ask TripWise" | Merged |
| #78 | `fix/ask-button-name` | Regression from #77 caught by the axe journey: on phones the button showed "Ask AI" but kept `aria-label="Ask TripWise AI"` (WCAG 2.5.3 label-in-name). The label is gone, so the visible words are the name ("Ask AI" / "Ask TripWise") | Merged |
| #79 | `polish/daily-chart-trip-days` | Analytics → Daily spending: the "Before trip" bar (flights, deposits ≈S$2.5K) flattened every trip day to a stub, and its wide label hid "Day 1". Outside-trip totals are now one line above the chart ("Paid before the trip S$2,514.15…"); bars are trip days only, so days compare and the allowance line is readable. The table view still lists every row. Full Playwright suite 25/25 | Merged |
| #80 | `fix/plan-skips-past-days` | Plan with AI pre-selected days already over (on Day 5 of the demo trip it picked yesterday, Day 4, because it had few stops). The default now starts from today; a finished trip falls back to all its days. Full Playwright suite 25/25 | Merged |
| #81 | `fix/rates-follow-provider-day` | Converter showed "Rate as of 20 Dec" on 21 Dec: rates were re-fetched only 12 h after the last fetch, so a fetch made just before open-er-api's daily update kept yesterday's rates for up to 12 h. Now also re-fetched once the stored rates are over 24.5 h old (still ≤ 1 attempt/hour); a fetch with nothing newer stores nothing. 3 new tests (2 fail on the old code); backend 305 | Merged |
| #82 | `fix/analytics-cent-rounding` | With today's rate the SGD-first e2e caught Expenses showing ≈S$1,848.27 and Analytics ≈S$1,848.28 for the same budget: analytics rounded each converted figure to cents and then formatting rounded again (47,000 × 0.039325 = 1848.2749999…). Converted analytics now stay unrounded until shown (`scaleAmount`), so both pages round once. 2 unit tests (44); full Playwright 25/25 | Merged |
| #83 | `fix/insights-approx-marks` | Insights in SGD mode showed converted figures as if exact ("Forecast final spend S$3,624.32", averages, goal "paid of" / "expected") beside ≈-marked ones. The shared `Approx` mark (now exported from finance.tsx) is applied to the three KPI cards and the goal figures; TWD view unchanged | Merged |
| #84 | `polish/category-list-approx` | Category breakdown (Analytics, Insights): converted totals now carry ≈ like the Expenses list, and a category not fully paid shows "≈S$213.93 paid" / "nothing paid yet" under its total, which was only in a hover title before (invisible on phones). Table view marks ≈ too. Full Playwright 25/25 | Merged |
| #85 | `polish/show-password` | Password fields had no way to check what was typed (painful on phones). New shared `PasswordInput` (ui/form.tsx) with an eye toggle (`aria-pressed`, keeps the value and autocomplete hints), used for all 8 password fields: sign-in, register, reset password, settings. Full Playwright 25/25 | Merged |
| #86 | `polish/home-quick-actions` | Home quick actions were tall tiles (icon stacked over the label, empty space below) while the trip overview uses compact rows. Home now uses the same row shape, saving ~40px on desktop | Merged |
| #87 | `fix/ask-label-spacing` | Follow-up to #78: the trip header read "Ask  TripWise" with a wide gap, because the label's pieces became separate flex children and the button's gap landed between them. The label is one span again | Merged |
| #88 | `polish/packed-day-duration` | The itinerary's packed-day warning read "about 10 h 0 min of planned activity". New `engine.hours_minutes` writes "10 h", "45 min", "1 h 30 min"; 1 test; backend 306 | Merged |
| #89 | `polish/no-ai-card-past-days` | Itinerary side column (xl): it was a sticky box capped at the window height with its own scroll area, so on a busy day the Spending card was cut off with no visible hint (headless/macOS hide scrollbars). New `useStickyTop` hook: a tall column scrolls with the page until its bottom shows, then sticks; a short one sticks 16px from the top as before. Also the "Plan Day N with AI" card no longer shows on days already over (the empty-day prompt still offers it). Full Playwright 25/25 | Merged |
| #90 | `fix/no-401-when-signed-out` | Every signed-out page load (sign-in, register, landing) POSTed /api/auth/token/refresh and got a 401, a red error in the console and network panel. The server now sets a readable, secret-free `tw_signed_in` cookie beside the HttpOnly refresh cookie (same lifetime; renewed on rotation, cleared on logout or a failed refresh), and `refreshSession` only asks when it is present. Sessions from before this need one more sign-in. 1 test; backend 307; full Playwright 25/25 | Merged |
| #91 | `polish/suggest-start-after-last` | Add/edit activity: with Starts empty on a day that has timed stops, a one-tap chip offers "Right after the last stop · 10:45 PM" (latest timed end on that day, same day only; the stop being edited is ignored). Fills the field, the end time follows. Full Playwright 25/25 | Merged |
| #92 | `deploy/render-blueprint` | `render.yaml` Blueprint for the backend (Docker, free plan, health check, migrate + currencies + demo seed on start, Daphne on `$PORT`) and a free PostgreSQL, with Vercel origins and secrets as `sync: false`. Start command verified in the built image with DEBUG off on an empty DB (seeded, health 200, sign-in sets Secure cookies). DEPLOYMENT.md: status + Blueprint section | Merged |
| #93 | `polish/overdue-days` | Unpaid deadlines say where they stand: "Pay vendor by 18 Dec 2026 · 3 days overdue" in the expense detail (red when overdue); Transactions rows show "Due … (due tomorrow / N days overdue)" for overdue or within-a-week deadlines, not only in deadline sort; Summary's recent list shows the due date for overdue items instead of the expense date. `deadlineNote()` in lib/expenses with 2 unit tests (46). Full Playwright 25/25 | Merged |
| #94 | `polish/converter-reference` | Currency converter: "TWD — New Taiwan Dollar" no longer truncates (Convert card widened to 1.6fr; From/To sit side by side only when the card is ≥32rem, via a container query). New quick-reference tables both ways (S$1…500 → NT$, NT$10…5,000 → S$) at the same rate; `referenceSteps()` scales the round amounts to the currency, 2 unit tests (48). Full Playwright 25/25 | Merged |
| #95 | `polish/balance-bars` | Settle up › Member balances: a thin diverging bar under each person (green right = the group owes them, red left = they owe), scaled to the largest balance around a neutral centre line, so who is furthest out is visible at a glance. Bars are aria-hidden; the signed amount carries the value. Full Playwright 25/25 | Merged |
| #96 | `polish/home-deadline-words` | Home › Payment deadlines badge uses the same wording as the expense pages ("3 days overdue", "Due tomorrow", "Due in 5 days") instead of "Overdue" / "5d left"; colours unchanged. Register/login/create-trip/axe journeys pass | Merged |
| #97 | `polish/trip-card-spent` | Trip card: "Spent≈S$3,043.51 / ≈S$3,146.00" wrapped mid-figure in narrow columns (Home). Now the spent amount stands alone (no-wrap) and a line under the bar reads "97% of the ≈S$3,146.00 budget", red when over. Register/login/create-trip/axe journeys pass | Merged |
| #98 | `fix/stale-payment-notification` | "X says they paid you · Confirm once you've received it." kept asking after the payment was answered. The notice now carries `reimbursement-submitted-<id>`; confirm / reject / cancel rewrite its body ("You confirmed you received it.", "You said you haven't received it.", "Bob cancelled it…") and mark it read. New test (308 backend). Full Playwright 25/25 | Merged |
| #100 | `polish/bookings-due-words` | Expenses › Bookings to pay: "Due 18 Dec 2026 · 3 days overdue" (red when overdue), same `deadlineNote()` wording as the other deadline views. Register/login/create-trip/axe journeys pass | Merged |
| #101 | `polish/plan-day-chips` | Plan with AI › Days to plan: an even grid (2 / 3 / 6 columns) instead of a wrap that left Day 6 alone; past days are dashed and muted with a "Past" tag; date and "N planned" / "Nothing planned" each get their own line. Full Playwright 25/25 | Merged |
| #102 | `polish/food-cards-no-empty-photo` | Food Discovery: when no place in the list has a photo, cards skip the empty 16:9 placeholder (it repeated the type icon already beside the name) so cards are ~170px shorter and a full row fits on screen; with any photo in the list, the placeholder stays so rows line up. Full Playwright 25/25 | Merged |
| #103 | `deploy/vercel-backend` | Backend can run as a Vercel Python function: `backend/api/index.py` (WSGI `app`), `backend/vercel.json` (all paths → the function, 60 s max), `backend/.vercelignore` (never uploads `.env`, `.venv`, media). On Vercel (`VERCEL` set) DB connections aren't held between requests and uploads go to `/tmp`. Frontend: `NEXT_PUBLIC_WS_URL=off` skips WebSockets and chat polls. Entry point checked locally with DEBUG off (health 200). Backend 308 | Merged |
| #104 | `docs/vercel-live` | Deployed everything on Vercel: backend project `tripwise-api` (https://tripwise-api-five.vercel.app) with Neon Postgres `tripwise-db`, migrated and seeded (demo trip #1); frontend `BACKEND_URL` + `NEXT_PUBLIC_WS_URL=off`. Live sweep: 21 pages × desktop/phone, 42/42 clean. DEPLOYMENT.md status + redeploy steps; `backend/.gitignore` from `vercel link` | Merged |
| #105 | `docs/tripwiseapp-url` | Main address is now https://tripwiseapp.vercel.app (tripwise.vercel.app is someone else's). Backend `FRONTEND_URL` points at it; CORS/CSRF accept it and the old delta-eight URL (checked with preflight requests; unknown origins refused). Live sweep on the new URL 21/21 | Merged |

| Check (latest branch) | Result |
|---|---|
| Backend `python manage.py test apps` | **308 passed** |
| Frontend unit tests, typecheck, lint | 48 passed, clean |
| Playwright `npx playwright test` | **25 / 25 passed** (AI endpoints are mocked in the browser; no Gemini usage). Includes axe on 17 pages × 2 widths and the SGD-first consistency spec |
| `npm run build` | Succeeds |

### Backlog, in planned order

1. ~~Natural time entry and overnight scheduling~~ (PR #3)
2. ~~Discovery Board~~ (PR #4)
3. ~~AI full-trip planning~~ (PR #5)
4. ~~Itinerary and map side by side~~ (PR #6)
5. ~~Transport comparison~~ (PR #7). Needs `GEOAPIFY_API_KEY` to show numbers.
6. ~~Place photos~~ (PR #11, Wikimedia Commons, free, no key; notable places only). Reviews and menus remain
   **blocked on a decision**: legitimate sources (Google Places, Yelp, Foursquare) need billing or a paid plan,
   which is ruled out. Nothing is faked meanwhile: members enter notes, and the `verified_*` fields stay empty.
7. ~~Accessibility and mobile pass~~ (PR #9). ~~Navigation and money-language pass~~ (PR #10).
8. ~~Deployment docs~~ (PR #8)
9. ~~Account security, Google onboarding, password reset, email branding~~ (PR #16)
10. ~~AI recommendations to board and itinerary, verified places~~ (PR #17)

### Outstanding (December 2026 audit)

- **Google sign-in, live:** backend paths are tested with mocked verified tokens, and the name prompt was tested in
  the browser. The real Google consent screen can't be automated; try it by hand on the login page.
- **User IDs between co-members:** trip APIs still use integer user IDs, guarded by membership. The UUID
  (`public_id`) exists and is shown in Settings. Moving every API to it is a larger change.
- **Grounding coverage:** only precise, name-matching places within 60 km are linked; streets, areas and less-mapped
  places are saved without a pin (by design). Hours, prices and ratings are not shown: no free, legitimate source.
- **Next:** remaining page reviews (chat, assistant, notifications, settings); consider an e2e journey for
  ideas to board with a mocked provider.

### Resuming

1. `git switch main && git pull`, then `git switch <branch in progress>` (table above).
2. Backend: `cd backend && .venv/Scripts/python.exe manage.py migrate && .venv/Scripts/python.exe manage.py runserver 127.0.0.1:8000`.
   During automated testing the server ran with `EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend`
   so no real email is sent; plain `runserver` uses SMTP from `backend/.env`.
3. Frontend: `cd frontend && npm run dev -- -p 3000`.
4. Checks: `manage.py test apps`, `npm run typecheck && npm run lint && npm run test:unit && npm run build`,
   `npx playwright test` (needs both servers running).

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
* **Place search and routes need a Geoapify key** (`GEOAPIFY_API_KEY`, free plan). Without it, members
  pin places or type coordinates, and day views show order lines only. Public transport routes aren't offered.
* **Map tiles default to OpenStreetMap's public servers**, which aren't for heavy production use. Set a
  domain-restricted `NEXT_PUBLIC_GEOAPIFY_MAP_KEY` (or another style) before launch.
* **Weather uses Open-Meteo's free, non-commercial API.** A commercial launch needs their paid plan or
  another provider. Forecasts only cover the next 16 days.
* **AI quality depends on Gemini.** Suggestions can be wrong; they are always labelled and must be
  accepted by a member. Google sometimes returns 503 when busy; TripWise retries once, then asks
  people to try again.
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

## Phase 2: professional UI/UX redesign and dual-currency display

Branches: `feature/professional-ui-ux-redesign` (from `feature/ui-refinement`) and
`feature/dual-currency-display` (from the redesign branch, merged back into it). Neither is
merged into `main`.

### Done
* **Design system.** Navy-first tokens (`#101D35` primary, `#6C91C7` accent blue, cool
  `#F5F7FB` canvas, slate text and borders), accessible status inks with bright fills, one
  sans-serif family. Cream and beige are gone and peach is a sparing accent only. Shared kit
  restyled: buttons (32/40/44px), 40px inputs, cards, badges, stats, notices, tabs, toasts,
  dialogs (focus trap and restore). New `FormSection` and `Disclosure` components.
* **Navigation.** Deep-navy sidebar with Overview, My Trips, Currency Converter,
  Notifications and Settings. Inside a trip it also lists the trip's sections. Mobile has a
  top bar, drawer and bottom tab bar. Trip workspace has a compact header plus mobile
  section tabs.
* **Dual currency.**
  * `Expense.rate_as_of` (migration `expenses/0003`, backfilled from `created_at`).
  * `GET /api/currencies/rates/?to=SGD&from=TWD,JPY` batch reference rates (unknown → `null`).
  * `RatesProvider` (session cache keyed on the user's home currency).
  * `lib/currency-display.ts` (pure rules: stored rate → reference rate → no conversion).
  * `<Money>`: original amount primary; hover, focus or tap shows the approximate home
    amount, rate, date and rate type. Used for every amount in the app.
  * Zero-decimal currencies (JPY, KRW, …).
* **Expenses.**
  * Finance strip: budget, actual, expected, forecast, remaining, outstanding.
  * Actual vs Expected vs Forecast as the main chart.
  * Transactions have search, sort (date, amount in trip currency, deadline), result count
    and mobile-friendly rows.
  * Clickable rows and cards use a stretched link, so `<Money>` is never nested inside
    another control.

### Verified
* Backend: currencies and expenses suites (43 tests) pass.
* Frontend: `npm run test:unit` (10 Node tests for the conversion rules and formatting),
  `tsc --noEmit` and `eslint src` are clean.
* In Chrome (desktop):
  * Sidebar and trip header render.
  * Hover tooltip shows NT$80,000 ≈ S$3,339.60 at the labelled sample rate.
  * Keyboard focus opens the tooltip and the accessible name includes the SGD amount.
  * Clicking a row opens the expense; tapping its amount only toggles the tooltip.

### Remaining
* Sectioned expense form with a split preview; settlement member cards; itinerary timeline;
  food card actions; simplified trip creation, invite, reimbursement, settings and profile
  forms; overview and My Trips layout refresh.
* Run the full backend suite and update and re-run the Playwright journeys, since the
  navigation markup changed.
* Visual checks at tablet and mobile widths. The dev machine ran out of memory during this
  session, the Next dev worker crashed (Windows 0xC0000142), and the 390px check could not
  be completed.

## Phase 3: smart travel experience (branch `feature/smart-travel-experience`)

TripWise is now a travel companion first, with finance as a supporting feature.

**Gemini smart planning** (see EXTERNAL_INTEGRATIONS.md → AI)
* Day planner on the itinerary: describe the day, set start/finish, pace and budget feel, get a
  timeline with reasons, warnings and "why this order". Keep/skip, edit, add your own, regenerate
  one slot, "relax" / "minimise backtracking" / "fit in more" / free-text changes, undo, regenerate,
  then add only the accepted items. Saved stops are never touched.
* Discover page: activity ideas (save as a place, or send to the planner) and food help limited to
  saved restaurants. Budget guidance on the Expenses summary. Ask TripWise assistant with follow-ups.
* Five backend services, schema-validated JSON, cache, per-user/global limits, in-flight guard, 429
  cooldown, one retry on Google 503, usage log, friendly errors that always point to the manual path.
* Verified live against Gemini (`gemini-3.5-flash-lite`): plan generated with a saved restaurant
  correctly referenced and "check opening hours" notes, and "relax" refine preserved skipped items.

**SGD-first currency**
* Each expense records its historical rate into SGD (`home_rate`, source, date) at creation or when
  its currency/rate changes; existing expenses were backfilled once. Never recalculated afterwards.
* A global, remembered toggle `S$ SGD | NT$ TWD` (local currency comes from the trip). SGD mode shows
  "≈ S$…" using the recorded rate, with the original amount in the tooltip; no rate → original amount.

**Simpler navigation and pages**
* Trip sections: Overview, Itinerary, Discover, Expenses, Group (with sub-tabs for map, food,
  transactions, settle up, insights, analytics, chat, members).
* Dashboard: current trip and today's/next activities, quick actions, trips, recent activity and a
  compact money card. Trip overview: quick actions, next-up timeline, compact budget.
* Itinerary: drag-and-drop reordering (locked stops stay put), clearer day tabs.

**Tests:** 193 backend tests, 14 frontend unit tests and 15 Playwright journeys pass, and the production build succeeds.

**Interactive map (MapLibre + Geoapify + Open-Meteo)**
* Real interactive map: pan, zoom, rotate, current location, scale, clustering, six colour-and-icon
  marker groups, numbered day stops, map/list toggle on phones.
* Search → choose → confirm on a draggable pin → save, optionally straight into a day. Approximate
  (area) results are flagged and the member is asked to drag the pin to the exact spot.
* Drop a pin, type coordinates, "Find on map" for an itinerary activity without a location, "Move
  pin", "Add to itinerary" from any place card. Map and itinerary share the same data.
* Walking/driving routes from Geoapify on request, with total and per-leg times. Without a provider,
  dashed order lines are explicitly labelled as not a route.
* Weather chips on itinerary days, with a rain notice suggesting indoor alternatives.

**Still open:** further simplification of the Add expense / Create trip forms; a live check of
Geoapify search and routing once a key is added (the code paths are covered by mocked tests).
