import { expect, test, type Page } from "@playwright/test";
import { isoDate, register, startExpense, uniqueEmail } from "./helpers";

/**
 * SGD-first on a trip kept in another currency (TWD). Rates are live, so exact SGD figures can't
 * be asserted; what must hold is that every page converts the same total the same way, exactly
 * once, and that the local view stays exact.
 */
test.describe.serial("SGD-first: a TWD trip", () => {
  let page: Page;
  let tripId = "";

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext()).newPage();
  });

  test.afterAll(async () => {
    await page?.context().close();
  });

  /** The big "Left in the budget today" figure, once it shows in `currency` (rates load async). */
  async function leftToday(currency: RegExp) {
    const label = page.getByText("Left in the budget today", { exact: true }).first();
    await expect(label).toBeVisible();
    const value = label.locator("xpath=following-sibling::div[1]");
    await expect(value).toHaveText(currency);
    return (await value.innerText()).replace(/\s+/g, "");
  }

  const amountOf = (shown: string) => Number(shown.replace(/[^\d.]/g, ""));

  test("set up a TWD trip with one expense", async () => {
    await register(page, "Sam E2E", uniqueEmail("sam"));
    await page.getByRole("button", { name: "New trip" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#trip-name").fill("E2E Taipei in TWD");
    await dialog.locator("#trip-destination").fill("Taipei, Taiwan");
    await dialog.locator("#trip-start").fill(isoDate(0));
    await dialog.locator("#trip-end").fill(isoDate(2));
    await dialog.getByRole("button", { name: /More options/ }).click();
    await dialog.locator("#trip-base").selectOption("TWD");
    await dialog.locator("#trip-dest-cur").selectOption("TWD");
    await dialog.locator("#trip-budget").fill("50000");
    await dialog.getByRole("button", { name: "Create trip" }).click();
    await expect(page).toHaveURL(/\/trips\/\d+$/);
    tripId = page.url().match(/\/trips\/(\d+)/)![1];

    const exp = await startExpense(page, tripId, "Night market snacks", "3000");
    await expect(exp.getByTestId("expense-summary")).toContainText("Night market snacks");
    await exp.getByRole("button", { name: "Add expense" }).click();
    await expect(exp).toBeHidden();
  });

  test("Expenses and Analytics show the same SGD figure, converted once", async () => {
    await page.goto(`/trips/${tripId}/expenses`);
    const onExpenses = await leftToday(/S\$[\d,]+\.\d\d/);
    await page.goto(`/trips/${tripId}/analytics`);
    const onAnalytics = await leftToday(/S\$[\d,]+\.\d\d/);

    expect(onExpenses).toMatch(/^≈S\$/);
    expect(onAnalytics).toBe(onExpenses);
    // NT$47,000 left. Any real TWD→SGD rate puts that between S$940 and S$4,700; converting
    // twice (the bug this guards against) would give tens of dollars.
    const rate = amountOf(onAnalytics) / 47000;
    expect(rate).toBeGreaterThan(0.02);
    expect(rate).toBeLessThan(0.1);
  });

  test("the local view stays exact", async () => {
    await page.goto(`/trips/${tripId}/analytics`);
    await page.getByText("NT$ TWD", { exact: true }).first().click();
    expect(await leftToday(/NT\$/)).toBe("NT$47,000.00");
    await page.getByText("S$ SGD", { exact: true }).first().click();
  });
});
