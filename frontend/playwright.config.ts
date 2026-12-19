import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end journeys against a running stack:
 *   backend  → http://127.0.0.1:8000 (Django/Daphne, DEBUG, PostgreSQL)
 *   frontend → http://localhost:3000 (next dev; proxies /api to the backend)
 * Start both first (see docs/TESTING.md). Each run registers fresh users.
 *
 * Uses the locally installed Google Chrome (no browser download). Set
 * PW_CHANNEL=chromium after `npx playwright install chromium` to use the bundled one.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "chrome",
      use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL ?? "chrome" },
    },
  ],
});
