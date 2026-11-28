import { defineConfig, devices } from "@playwright/test";

/**
 * Staging / UAT suite (test_credentials.md). Run: `npm run test:e2e:admin`.
 * - desktop project: every spec (API + UI) once.
 * - tablet / mobile projects: only journeys.spec.ts (per-role page walk + screenshots at 768 / 390 px).
 * Evidence: screenshots in test-results/evidence/**, HTML report in test-results/admin-report.
 */
const BASE = process.env.STAGING_URL ?? "https://signature-crm-staging.vercel.app";
export default defineConfig({
  testDir: "./tests/e2e/admin",
  testMatch: /.*\.spec\.ts/,
  timeout: 300_000,
  retries: 1,
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/admin-artifacts",
  reporter: [["list"], ["html", { outputFolder: "test-results/admin-report", open: "never" }], ["json", { outputFile: "test-results/admin-results.json" }]],
  use: { baseURL: BASE, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } } },
    { name: "tablet", testMatch: /journeys\.spec\.ts/, use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 768, height: 1024 } } },
    { name: "mobile", testMatch: /journeys\.spec\.ts/, use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 390, height: 844 } } },
  ],
});
