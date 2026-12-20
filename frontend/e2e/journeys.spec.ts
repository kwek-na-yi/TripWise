import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { isoDate, login, PASSWORD, register, startExpense, uniqueEmail } from "./helpers";

/**
 * The 12 core journeys, run in order against one fresh trip:
 * register, login, create trip, invite, join, add expense, split, record
 * reimbursement, confirm reimbursement, itinerary stops, save restaurant,
 * view analytics.
 */
test.describe.serial("TripWise core journeys", () => {
  const alex = { name: "Alex E2E", email: uniqueEmail("alex") };
  const bea = { name: "Bea E2E", email: uniqueEmail("bea") };
  let ctxA: BrowserContext;
  let ctxB: BrowserContext;
  let a: Page;
  let b: Page;
  let tripId = "";
  let inviteCode = "";

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    ctxA = await browser.newContext();
    ctxB = await browser.newContext();
    a = await ctxA.newPage();
    b = await ctxB.newPage();
  });

  test.afterAll(async () => {
    await ctxA?.close();
    await ctxB?.close();
  });

  test("1. register", async () => {
    await register(a, alex.name, alex.email);
    // A brand-new account has no trips yet, so it is greeted rather than welcomed back.
    await expect(a.getByRole("heading", { name: /^Welcome, Alex/ })).toBeVisible();
  });

  test("2. login", async () => {
    await ctxA.clearCookies();
    await a.goto("/overview");
    await expect(a).toHaveURL(/\/login/);
    await login(a, alex.email);
    // A brand-new account has no trips yet, so it is greeted rather than welcomed back.
    await expect(a.getByRole("heading", { name: /^Welcome, Alex/ })).toBeVisible();
  });

  test("3. create trip", async () => {
    await a.getByRole("button", { name: "New trip" }).first().click();
    const dialog = a.getByRole("dialog");
    await dialog.locator("#trip-name").fill("E2E Seoul Weekend");
    await dialog.locator("#trip-destination").fill("Seoul, South Korea");
    await dialog.locator("#trip-start").fill(isoDate(0));
    await dialog.locator("#trip-end").fill(isoDate(3));
    // Keep everything in one currency so the amounts below are exact. Currencies live under
    // "More options" (the local one is normally detected from the destination).
    await dialog.getByRole("button", { name: /More options/ }).click();
    await dialog.locator("#trip-base").selectOption("SGD");
    await dialog.locator("#trip-dest-cur").selectOption("SGD");
    await dialog.locator("#trip-budget").fill("2000");
    await dialog.getByRole("button", { name: "Create trip" }).click();
    await expect(a).toHaveURL(/\/trips\/\d+$/);
    tripId = a.url().match(/\/trips\/(\d+)/)![1];
    await expect(a.getByText("E2E Seoul Weekend").first()).toBeVisible();
  });

  test("4. invite with a code", async () => {
    await a.goto(`/trips/${tripId}/manage`);
    await a.getByRole("button", { name: "Generate code" }).click();
    const code = a.getByTestId("invite-code");
    await expect(code).toHaveText(/^[A-Z0-9]{8}$/);
    inviteCode = (await code.textContent())!.trim();
  });

  test("5. join with the code", async () => {
    await register(b, bea.name, bea.email);
    await b.getByRole("button", { name: "Join with code" }).first().click();
    const dialog = b.getByRole("dialog");
    await dialog.locator("#join-code").fill(inviteCode);
    await dialog.getByRole("button", { name: "Join trip" }).click();
    await expect(b).toHaveURL(new RegExp(`/trips/${tripId}$`));
    await expect(b.getByText("E2E Seoul Weekend").first()).toBeVisible();
  });

  test("6. add an expense (equal split)", async () => {
    const dialog = await startExpense(a, tripId, "Korean BBQ dinner", "120");
    // What will be saved is spelled out above the button before anything is sent.
    await expect(dialog.getByTestId("expense-summary")).toContainText("paid");
    await expect(dialog.getByTestId("expense-summary")).toContainText("Korean BBQ dinner, split 2 ways");
    await dialog.getByRole("button", { name: "Add expense" }).click();
    await expect(dialog).toBeHidden();
    await expect(a.getByText("Korean BBQ dinner").first()).toBeVisible();
  });

  test("7. split by fixed amounts (validated)", async () => {
    const dialog = await startExpense(a, tripId, "Museum tickets", "100");
    await dialog.getByRole("radio", { name: "Fixed", exact: true }).click();
    await dialog.getByLabel(`Amount for ${alex.name}`).fill("30");
    await dialog.getByLabel(`Amount for ${bea.name}`).fill("60");
    await expect(dialog.getByTestId("expense-summary")).toContainText("doesn't add up yet");
    await dialog.getByRole("button", { name: "Add expense" }).click();
    // 30 + 60 ≠ 100: blocked before anything is saved
    await expect(dialog.getByText("Fixed amounts total 90.00 but the expense is 100.00.")).toBeVisible();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(`Amount for ${bea.name}`).fill("70");
    await dialog.getByRole("button", { name: "Add expense" }).click();
    await expect(dialog).toBeHidden();
    await expect(a.getByText("Museum tickets").first()).toBeVisible();
  });

  test("7b. edit an expense: the form opens filled in and saves in one step", async () => {
    await a.goto(`/trips/${tripId}/expenses/transactions`);
    await a.getByRole("button", { name: "Museum tickets", exact: true }).first().click();
    await a.getByRole("dialog").getByRole("button", { name: "Edit" }).click();
    const dialog = a.getByRole("dialog", { name: "Edit expense" });
    await expect(dialog.locator("#exp-amount")).toHaveValue("100");
    await expect(dialog.getByLabel(`Amount for ${bea.name}`)).toHaveValue("70");
    await dialog.locator("#exp-desc").fill("Museum tickets (with audio guide)");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();
    await expect(a.getByText("Museum tickets (with audio guide)").first()).toBeVisible();
  });

  test("8. member records a reimbursement", async () => {
    await b.goto(`/trips/${tripId}/settlements`);
    // Bea owes 60 (half of 120) + 70 = 130
    await expect(b.getByText(/130\.00/).first()).toBeVisible();
    await b.getByRole("button", { name: "Pay back" }).first().click();
    const dialog = b.getByRole("dialog");
    await dialog.locator("#pay-amount").fill("50");
    await dialog.getByRole("button", { name: "Submit payment" }).click();
    await expect(dialog).toBeHidden();
    await expect(b.getByText(/awaiting confirmation/i).first()).toBeVisible();
  });

  test("9. recipient confirms the reimbursement", async () => {
    await a.goto(`/trips/${tripId}/settlements`);
    await expect(a.getByText(/says they paid you S\$50\.00/)).toBeVisible();
    await a.getByRole("button", { name: "Confirm receipt" }).click();
    await expect(a.getByRole("heading", { name: "Needs your confirmation" })).toBeHidden();
    await expect(a.getByText("Confirmed", { exact: true }).first()).toBeVisible();
    await expect(a.getByText("Partially paid", { exact: true }).first()).toBeVisible();
    // 130 − 50 = 80 still outstanding
    await expect(a.getByText(/80\.00/).first()).toBeVisible();
  });

  test("10. build an itinerary day", async () => {
    await a.goto(`/trips/${tripId}/itinerary`);
    for (const [title, time] of [
      ["Gyeongbokgung Palace", "09:30"],
      ["Gwangjang Market lunch", "12:30"],
    ]) {
      await a.getByRole("button", { name: "Add activity" }).first().click();
      const dialog = a.getByRole("dialog");
      await dialog.locator("#stop-title").fill(title);
      await dialog.locator("#stop-start").fill(time);
      await dialog.getByRole("button", { name: "Add to day" }).click();
      await expect(dialog).toBeHidden();
      await expect(a.getByText(title).first()).toBeVisible();
    }
    // Travel time was never entered, so the engine must say so rather than guess.
    await expect(a.getByText(/travel time/i).first()).toBeVisible();

    // Natural time entry and an overnight activity: 7pm until 2am the next day.
    await a.getByRole("button", { name: "Add activity" }).first().click();
    const dialog = a.getByRole("dialog");
    await dialog.locator("#stop-title").fill("Hongdae night out");
    await dialog.locator("#stop-start").fill("7pm");
    await dialog.locator("#stop-end").fill("2am");
    await expect(dialog.getByTestId("stop-when")).toContainText("7:00 PM");
    await expect(dialog.getByTestId("stop-when")).toContainText("2:00 AM");
    await expect(dialog.getByTestId("stop-when")).toContainText("overnight");
    await dialog.getByRole("button", { name: "Add to day" }).click();
    await expect(dialog).toBeHidden();
    // The card names the real end date rather than "next day".
    await expect(a.getByText(/^7:00 PM – \w{3}, \d{1,2} \w{3}, 2:00 AM · 7h$/)).toBeVisible();
  });

  test("10b. AI day planner opens on request and never calls AI by itself", async () => {
    let aiCalls = 0;
    a.on("request", (r) => {
      if (/\/ai\/(plans|recommend)/.test(r.url()) && r.method() === "POST") aiCalls += 1;
    });
    await a.goto(`/trips/${tripId}/itinerary`);
    await a.getByRole("button", { name: "Plan with AI" }).click();
    await expect(a.getByLabel("What would you like to do?")).toBeVisible();
    await a.getByLabel("What would you like to do?").fill("Palaces in the morning, market food for lunch");
    await expect(a.getByRole("button", { name: "Suggest a plan" })).toBeVisible();
    await a.goto(`/trips/${tripId}/discover`);
    await expect(a.getByRole("heading", { name: "Discover" })).toBeVisible();
    expect(aiCalls).toBe(0);
  });

  test("10c. map: drop a pin, confirm it, add it to a day and see it numbered", async () => {
    const outbound: string[] = [];
    a.on("request", (r) => {
      if (/geoapify\.com/.test(r.url())) outbound.push(r.url());
    });
    await a.goto(`/trips/${tripId}/map`);
    const map = a.getByTestId("trip-map");
    await expect(map.locator("canvas")).toBeVisible();
    // Search is either on (GEOAPIFY_API_KEY set) or honestly marked off; manual pinning works either way.
    const search = a.getByLabel("Search for a place");
    await expect(search).toBeVisible();
    if (await search.isDisabled()) await expect(a.getByText("Place search and routes are off")).toBeVisible();
    else await expect(a.getByText("Place search and routes are off")).toHaveCount(0);
    // Zoom and pan respond.
    await a.getByRole("button", { name: "Zoom in" }).click();
    const box = (await map.boundingBox())!;
    await a.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await a.mouse.down();
    await a.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, { steps: 5 });
    await a.mouse.up();

    await a.getByRole("button", { name: "Drop a pin" }).click();
    await map.click({ position: { x: box.width / 2, y: box.height / 2 } });
    const confirm = a.getByTestId("confirm-place");
    await expect(confirm.getByText("Is this the right place?")).toBeVisible();
    await confirm.getByLabel("Name").fill("N Seoul Tower");
    await confirm.getByLabel("Add to itinerary").selectOption({ index: 1 });
    await confirm.getByRole("button", { name: "Save and add to day" }).click();

    const details = a.getByTestId("place-details");
    await expect(details.getByRole("heading", { name: "N Seoul Tower" })).toBeVisible();
    await expect(details.getByText("Pinned on the map")).toBeVisible();
    await expect(details.getByText("Day 1", { exact: true })).toBeVisible();

    // The day view numbers stops in itinerary order (three earlier stops have no location).
    await a.getByRole("tab", { name: "Day 1" }).click();
    await expect(a.getByRole("button", { name: /Stop 4: N Seoul Tower/ })).toBeVisible();
    await expect(a.getByText(/no location/i).first()).toBeVisible();

    // Category filter hides and shows markers.
    await a.getByRole("tab", { name: "All places" }).click();
    await expect(a.getByRole("button", { name: "N Seoul Tower", exact: true })).toBeVisible();
    await a.getByRole("button", { name: /^Sights/ }).click();
    await expect(a.getByRole("button", { name: "N Seoul Tower", exact: true })).toBeHidden();
    await a.getByRole("button", { name: /^Sights/ }).click();

    // The itinerary shares the same data, with the day's map beside the list.
    await a.goto(`/trips/${tripId}/itinerary`);
    await expect(a.getByText("N Seoul Tower").first()).toBeVisible();
    const dayMap = a.getByTestId("day-map");
    await dayMap.getByRole("button", { name: /Stop 4: N Seoul Tower/ }).click();
    await expect(a.getByTestId("itinerary-stop").filter({ hasText: "N Seoul Tower" }).locator(".ring-2")).toBeVisible();
    await expect(dayMap.getByRole("link", { name: /Full map and routes/ })).toHaveAttribute("href", /\/map\?day=\d+/);
    expect(outbound).toEqual([]);
  });

  test("10d. map on a phone: list view and large controls", async () => {
    const phone = await ctxA.newPage();
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto(`/trips/${tripId}/map`);
    await expect(phone.getByTestId("trip-map").locator("canvas")).toBeVisible();
    const zoom = await phone.getByRole("button", { name: "Zoom in" }).boundingBox();
    expect(zoom!.width).toBeGreaterThanOrEqual(36);
    await phone.getByRole("radio", { name: "List" }).click();
    await expect(phone.getByTestId("trip-map")).toBeHidden();
    await phone.getByRole("button", { name: /N Seoul Tower/ }).click();
    await expect(phone.getByTestId("trip-map")).toBeVisible();
    await expect(phone.getByTestId("place-details").getByRole("heading", { name: "N Seoul Tower" })).toBeVisible();
    await phone.close();
  });

  test("11. save a restaurant", async () => {
    await a.goto(`/trips/${tripId}/food`);
    await a.getByRole("button", { name: "Save a place" }).first().click();
    const dialog = a.getByRole("dialog");
    await dialog.locator("#f-name").fill("Myeongdong Kyoja");
    await dialog.locator("#f-cuisine").fill("Kalguksu");
    await dialog.getByRole("button", { name: "Save place" }).click();
    await expect(dialog).toBeHidden();
    await expect(a.getByText("Myeongdong Kyoja").first()).toBeVisible();
    await a.getByRole("button", { name: "Vote for Myeongdong Kyoja" }).first().click();
    await expect(a.getByRole("button", { name: "Vote for Myeongdong Kyoja" }).first()).toHaveAttribute("aria-pressed", "true");
  });

  test("11b. group board: suggest, catch a duplicate, keen and comment across members", async () => {
    await b.goto(`/trips/${tripId}/board`);
    await b.getByRole("button", { name: "Suggest a place" }).click();
    let dialog = b.getByRole("dialog");
    await dialog.locator("#suggest-name").fill("Bukchon Hanok Village");
    await dialog.locator("#suggest-address").fill("Jongno-gu");
    await dialog.getByRole("button", { name: "Suggest", exact: true }).click();
    await expect(dialog).toBeHidden();
    const card = b.getByTestId("board-card").filter({ hasText: "Bukchon Hanok Village" });
    await expect(card).toBeVisible();

    // The restaurant saved in Food is on the board too, with its vote counted as "keen".
    await expect(b.getByTestId("board-card").filter({ hasText: "Myeongdong Kyoja" }).getByTestId("keen-summary")).toBeVisible();

    // Suggesting the same place again is caught.
    await b.getByRole("button", { name: "Suggest a place" }).click();
    dialog = b.getByRole("dialog");
    await dialog.locator("#suggest-name").fill("bukchon hanok village");
    await dialog.getByRole("button", { name: "Suggest", exact: true }).click();
    await expect(dialog.getByText(/already on the board/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(b.getByTestId("board-card").filter({ hasText: "Bukchon Hanok Village" })).toHaveCount(1);

    // Another member is keen and asks a question.
    await a.goto(`/trips/${tripId}/board`);
    const aCard = a.getByTestId("board-card").filter({ hasText: "Bukchon Hanok Village" });
    await aCard.getByRole("button", { name: "I'm keen" }).click();
    await expect(aCard.getByRole("button", { name: "Keen" })).toHaveAttribute("aria-pressed", "true");
    await expect(aCard.getByTestId("keen-summary")).toContainText("1 of 2");
    await aCard.getByRole("button", { name: /Comments on Bukchon/ }).click();
    dialog = a.getByRole("dialog");
    await dialog.getByLabel("Add a comment").fill("Best early morning before the crowds?");
    await dialog.getByRole("button", { name: "Post" }).click();
    await expect(dialog.getByText("Best early morning before the crowds?")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(aCard.getByRole("button", { name: /Comments on Bukchon.*: 1$/ })).toBeVisible();
  });

  test("11c. plan several days with AI from the board, review and add only what you choose", async () => {
    // The AI endpoints are answered here, so this journey never spends a real Gemini request.
    const item = (ref: string, start: string, end: string, title: string, extra = {}) => ({
      ref, source: "ai", start_time: start, end_time: end, duration_minutes: 60, title, kind: "ACTIVITY", place_name: "", place_id: null,
      existing_stop_id: null, reason: "Close to the palace", notes: "", warnings: [], computed: [], distance_km: null, accepted: true, ...extra,
    });
    const plan = {
      id: 990001, day: 0, date: isoDate(20), request: "", preferences: {}, status: "DRAFT", title: "Palaces and tea", summary: "An easy first day.",
      rationale: "Everything is in Jongno.", version: 1, batch: "e2ebatch", model: "test", can_undo: false, created_at: "", updated_at: "",
      items: [item("a1", "10:00", "12:00", "Gyeongbokgung Palace", { warnings: ["Check opening hours"] }), item("a2", "12:30", "13:30", "Lunch near Insadong", { kind: "MEAL" })],
    };
    let applied: unknown = null;
    // Fail closed: any other AI request is aborted rather than reaching Gemini.
    await a.route(/\/ai\/(trip-plans|plans|recommend)/, (route) => route.abort());
    await a.route(/\/ai\/trip-plans/, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 201, json: { batch: "e2ebatch", summary: "Two calm days in central Seoul.", plans: [plan], skipped_days: [] } })
        : route.fulfill({ status: 200, json: { batch: "e2ebatch", summary: "", plans: [plan], skipped_days: [] } }),
    );
    await a.route(/\/ai\/plans\/990001\/apply/, (route) => {
      applied = route.request().postDataJSON();
      return route.fulfill({ status: 200, json: { added: [{}], day: 0 } });
    });

    await a.goto(`/trips/${tripId}/board`);
    await a.getByRole("link", { name: "Plan my trip with AI" }).click();
    await expect(a.getByRole("heading", { name: "Plan the trip with AI" })).toBeVisible();
    await a.getByLabel("What would you like?").fill("Palaces and tea houses, slow mornings");
    await a.getByRole("button", { name: /^Draft \d+ days?$/ }).click();

    const day = a.getByTestId("trip-plan-day");
    await expect(day.getByText("Palaces and tea")).toBeVisible();
    await expect(day.getByText("10:00 AM – 12:00 PM")).toBeVisible();
    await expect(day.getByText("Check opening hours")).toBeVisible();
    await day.getByLabel("Include Lunch near Insadong").uncheck();
    await day.getByRole("button", { name: /^Add 1 to/ }).click();
    await expect(day.getByText("Added to itinerary")).toBeVisible();
    expect(applied).toEqual({ refs: ["a1"] });
    await a.unrouteAll();
  });

  test("11d. plan a day from picked board places; an unfit plan says why and offers fixes", async () => {
    // AI answered here (never Gemini). The plan carries the server's travel and feasibility checks.
    const sent: Record<string, unknown>[] = [];
    const leg = {
      from: "Bukchon Hanok Village", gap_minutes: 10, best: "transit", status: "ok", straight_km: 4.2, directions_url: "https://www.google.com/maps/dir/?api=1",
      options: [{ mode: "transit", minutes: 35, distance_km: 5.1, approximate: true, steps: [{ kind: "walk", text: "", minutes: 5, distance_m: 300 }, { kind: "ride", text: "Take the Line 3 toward Ogeum (4 stops)", minutes: 12, distance_m: 4000 }] }],
    };
    const plan = (fits: boolean) => ({
      id: 990002, day: 0, date: isoDate(20), request: "Plan the day around the places we picked.", preferences: { start_time: "10:00", end_time: "21:30", pace: "balanced", budget: "moderate", include_meals: true },
      status: "DRAFT", title: "Hanok and dumplings", summary: "", rationale: "", version: 1, batch: "", model: "test", can_undo: false, created_at: "", updated_at: "",
      items: [
        { ref: "b1", source: "ai", start_time: "10:00", end_time: "11:30", duration_minutes: 90, title: "Bukchon Hanok Village", kind: "ACTIVITY", place_name: "Bukchon Hanok Village", place_id: 1, existing_stop_id: null, reason: "", notes: "", warnings: [], computed: [], distance_km: null, accepted: true, leg: null, hours: { status: "unverified", message: "Opening hours could not be verified. Please check with the venue before visiting.", today: "", source: "", checked_at: null } },
        { ref: "b2", source: "ai", start_time: "11:40", end_time: "12:40", duration_minutes: 60, title: "Myeongdong Kyoja", kind: "MEAL", place_name: "Myeongdong Kyoja", place_id: 2, existing_stop_id: null, reason: "", notes: "", warnings: [], computed: fits ? [] : ["Only 10 min to get here from “Bukchon Hanok Village”, but it takes about 35 min by public transport."], distance_km: null, accepted: true, leg: fits ? { ...leg, gap_minutes: 60 } : leg, hours: { status: "open", message: "", today: "10:30 AM–9:00 PM", source: "OpenStreetMap via Geoapify", checked_at: "2026-12-21T02:00:00+00:00" } },
      ],
      analysis: {
        mode: "only", selected_place_ids: [],
        feasibility: fits ? { fits: true, reasons: [], suggestions: [] } : { fits: false, reasons: [{ code: "travel", text: "Myeongdong Kyoja: Only 10 min to get here from “Bukchon Hanok Village”, but it takes about 35 min by public transport." }], suggestions: [{ action: "pace:relaxed", text: "Try a relaxed pace with fewer stops" }] },
      },
    });
    await a.route(/\/ai\/(trip-plans|plans|recommend)/, (route) => route.abort());
    await a.route(/\/ai\/plans(\?.*)?$/, (route) => {
      if (route.request().method() === "GET") return route.fulfill({ status: 200, json: [] });
      sent.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: plan(sent.length > 1) });
    });
    await a.route(/\/ai\/plans\/990002$/, (route) => route.fulfill({ status: 204, body: "" }));

    await a.goto(`/trips/${tripId}/itinerary`);
    await a.getByRole("button", { name: "Plan with AI" }).click();
    const picker = a.getByRole("list", { name: "Saved places" });
    await picker.getByRole("checkbox", { name: /Bukchon Hanok Village/ }).click();
    await picker.getByRole("checkbox", { name: /Myeongdong Kyoja/ }).click();
    await expect(a.getByRole("list", { name: "Picked places" }).getByRole("listitem")).toHaveCount(2);
    await a.getByRole("radio", { name: "Just these places" }).click();
    await a.getByRole("button", { name: "Plan the day with 2 places" }).click();

    expect(sent[0].mode).toBe("only");
    expect((sent[0].place_ids as number[]).length).toBe(2);
    const panel = a.getByTestId("plan-feasibility");
    await expect(panel.getByText("Your selected activities may not fit into this day")).toBeVisible();
    await expect(panel.getByText(/Only 10 min to get here/)).toBeVisible();
    const travel = a.getByTestId("plan-leg");
    await expect(travel.getByText("35 min by public transport")).toBeVisible();
    await travel.getByRole("button", { name: "Steps" }).click();
    await expect(travel.getByText("Take the Line 3 toward Ogeum (4 stops)")).toBeVisible();
    await expect(a.getByText("Open 10:30 AM–9:00 PM that day")).toBeVisible();
    await expect(a.getByText("Opening hours could not be verified. Please check with the venue before visiting.")).toBeVisible();

    // One click: plan again at a relaxed pace, keeping the same picks.
    await panel.getByRole("button", { name: "Try a relaxed pace with fewer stops" }).click();
    await expect(a.getByTestId("plan-fits")).toBeVisible();
    expect(sent[1].pace).toBe("relaxed");
    expect(sent[1].place_ids).toEqual(sent[0].place_ids);
    await a.unrouteAll();
  });

  test("12. view analytics", async () => {
    await a.goto(`/trips/${tripId}/analytics`);
    await expect(a.getByRole("heading", { name: "Analytics", exact: true })).toBeVisible();
    await expect(a.getByText("No spending to analyse yet")).toBeHidden();
    // 120 + 100 spent; the 50 reimbursement is not expenditure
    await expect(a.getByText(/220(\.00)?/).first()).toBeVisible();
  });

  test("13. accessibility: no WCAG 2.1 A/AA violations on the main pages, desktop and phone", async () => {
    test.setTimeout(480_000); // 34 full-page scans
    const pages = [
      "/overview", "/trips", "/notifications", "/settings", "/currency",
      `/trips/${tripId}`, `/trips/${tripId}/itinerary`, `/trips/${tripId}/map`, `/trips/${tripId}/board`, `/trips/${tripId}/plan`, `/trips/${tripId}/food`, `/trips/${tripId}/chat`, `/trips/${tripId}/manage`,
      `/trips/${tripId}/expenses`, `/trips/${tripId}/expenses/transactions`, `/trips/${tripId}/settlements`, `/trips/${tripId}/expenses/insights`,
    ];
    const phone = await ctxA.newPage();
    await phone.setViewportSize({ width: 390, height: 844 });
    const found: string[] = [];
    for (const page of [a, phone]) {
      for (const path of pages) {
        await page.goto(path);
        await page.waitForLoadState("networkidle").catch(() => {});
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        for (const v of violations) found.push(`${page === a ? "desktop" : "phone"} ${path}: ${v.id} (${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")})`);
        if (page === phone) {
          // Elements sticking out past the screen edge, ignoring those inside their own horizontal scroller.
          const wide = await page.evaluate(() =>
            [...document.querySelectorAll("body *")]
              .filter((el) => {
                if (el.getBoundingClientRect().right <= window.innerWidth + 1) return false;
                for (let p = el.parentElement; p; p = p.parentElement) if (["auto", "scroll", "hidden"].includes(getComputedStyle(p).overflowX)) return false;
                return true;
              })
              .slice(0, 3)
              .map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}"`),
          );
          if (wide.length) found.push(`phone ${path}: wider than the screen: ${wide.join("; ")}`);
          // The page itself must not scroll sideways (catches absolutely positioned children escaping a scroller).
          const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
          if (sw > cw + 1) found.push(`phone ${path}: page scrolls sideways (${sw}px wide on a ${cw}px screen)`);
        }
      }
    }
    await phone.close();
    expect(found).toEqual([]);
  });

  test("14. a server outage keeps you signed in and recovers by itself", async () => {
    await a.route("**/api/**", (r) => r.abort("connectionrefused"));
    await a.goto("/overview");
    await expect(a.getByRole("alert").getByText("Can't reach TripWise")).toBeVisible();
    await expect(a).not.toHaveURL(/\/login/);
    await a.unroute("**/api/**");
    await expect(a.getByRole("heading", { name: /Welcome/ })).toBeVisible({ timeout: 15_000 });
  });

  test("15. Sign in with Google lands on Home (Google itself stood in by a fake script)", async ({ browser }: { browser: Browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    // What the backend returns after verifying a Google credential: a normal session for that account.
    const session = await (await page.request.post("/api/auth/login", { data: { email: bea.email, password: PASSWORD } })).json();
    await page.route("**/api/auth/google", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ access: session.access, user: session.user }) })
        : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, client_id: "e2e.apps.googleusercontent.com" }) }),
    );
    await page.route("https://accounts.google.com/gsi/client", (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: `window.google = { accounts: { id: {
          initialize(o) { window.__cb = o.callback; },
          renderButton(el) { const b = document.createElement("button"); b.textContent = "Continue with Google"; b.onclick = () => window.__cb({ credential: "e2e" }); el.appendChild(b); },
        } } };`,
      }),
    );
    await page.goto("/login");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page).toHaveURL(/\/overview/);
    await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
    await ctx.close();
  });
});
