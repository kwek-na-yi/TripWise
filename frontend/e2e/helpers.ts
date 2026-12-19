import { expect, type Page } from "@playwright/test";

export const PASSWORD = "E2e-Journey!2026";

export function uniqueEmail(tag: string) {
  return `e2e-${Date.now().toString(36)}-${tag}@example.test`;
}

export function isoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function register(page: Page, name: string, email: string) {
  await page.goto("/register");
  await page.locator("#display_name").fill(name);
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.locator("#confirm").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/overview/);
}

export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/overview/);
}

/** Opens the add-expense modal, fills the basics and returns the dialog. */
export async function startExpense(page: Page, tripId: string, description: string, amount: string) {
  await page.goto(`/trips/${tripId}/expenses/transactions`);
  await page.getByRole("button", { name: "Add expense" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#exp-desc").fill(description);
  await dialog.locator("#exp-amount").fill(amount);
  return dialog;
}
