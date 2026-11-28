import { defineConfig, devices } from "@playwright/test";

/**
 * UI evidence suite for the UAT fixes: every form / modal / dropdown / share dialog / tab, driven in a real browser on the dev-preview fixture
 * screens (real components, fixture data, no login, no database). Network calls a form makes are intercepted so the test can assert the exact
 * payload the browser sends (normalised mobile / Aadhaar / PAN / UTR, no Customer Source, …). Screenshots: test-evidence/ui/<feature>/.
 * Run: `npx playwright test -c playwright.ui-evidence.config.ts` (UI_BASE_URL=http://localhost:3000 to reuse a running `next dev`).
 */
const PORT = 3210;
const BASE = process.env.UI_BASE_URL ?? `http://localhost:${PORT}`;
export default defineConfig({
  testDir: "./tests/e2e/ui-evidence",
  testMatch: /.*\.spec\.ts/,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/ui-evidence-artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/ui/html-report", open: "never" }],
    ["json", { outputFile: "test-evidence/ui/results.json" }],
  ],
  use: { baseURL: BASE, trace: "retain-on-failure", navigationTimeout: 120_000 },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } },
    },
    {
      name: "mobile",
      testMatch: /90-responsive\.spec\.ts/,
      use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: process.env.UI_BASE_URL
    ? undefined
    : { command: `npx next dev -p ${PORT}`, url: `${BASE}/dev-preview/login`, reuseExistingServer: true, timeout: 300_000 },
});
