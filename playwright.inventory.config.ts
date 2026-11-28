import { defineConfig, devices } from "@playwright/test";

/**
 * Projects & Plots real-stack evidence suite. Runs against a running app (default http://localhost:3000, override with STAGING_URL).
 * Data is read-only except invalid requests that must be rejected.
 * Run: `npx playwright test -c playwright.inventory.config.ts`. Screenshots: test-results/evidence/inventory/<viewport>/.
 */
process.env.STAGING_URL ??= "http://localhost:3000";
const BASE = process.env.STAGING_URL;
const chrome = { ...devices["Desktop Chrome"], channel: "chrome" as const };
export default defineConfig({
  testDir: "./tests/e2e/inventory",
  testMatch: /.*\.spec\.ts/,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  retries: 1,
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/inventory-artifacts",
  reporter: [["list"], ["html", { outputFolder: "test-results/inventory-report", open: "never" }]],
  use: { baseURL: BASE, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...chrome, viewport: { width: 1280, height: 900 } } },
    { name: "tablet", use: { ...chrome, viewport: { width: 768, height: 1024 } } },
    {
      name: "mobile",
      use: { ...chrome, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
  ],
});
