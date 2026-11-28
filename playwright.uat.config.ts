import { defineConfig, devices } from "@playwright/test";

/**
 * UAT bug-fix evidence suite (branch fix/uat-associates-payments-validation).
 * Runs the LOCAL build of this branch (`next dev` on :3200, real .env → hosted DEV Supabase) as uat.superadmin.60 (password read at runtime from
 * test_credentials.md; never copied). Test data is prefixed `ZZ-UAT`. Every step saves a full-page screenshot under test-evidence/uat/<feature>/.
 * Run: `npx playwright test -c playwright.uat.config.ts`  (UAT_BASE_URL=https://… to target a deployed build instead).
 */
const PORT = 3200;
const BASE = process.env.UAT_BASE_URL ?? `http://localhost:${PORT}`;
export default defineConfig({
  testDir: "./tests/e2e/uat",
  testMatch: /.*\.spec\.ts/,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  retries: 0,
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/uat-artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/uat/html-report", open: "never" }],
    ["json", { outputFile: "test-evidence/uat/results.json" }],
  ],
  use: {
    baseURL: BASE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    navigationTimeout: 90_000,
    actionTimeout: 20_000,
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } },
    },
    {
      name: "mobile",
      testMatch: /responsive\.spec\.ts/,
      use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: process.env.UAT_BASE_URL
    ? undefined
    : {
        command: `npx next dev -p ${PORT}`,
        url: `${BASE}/login`,
        reuseExistingServer: true,
        timeout: 300_000,
        env: { NEXT_PUBLIC_APP_URL: BASE },
      },
});
