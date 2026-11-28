import { defineConfig, devices } from "@playwright/test";

/**
 * Associate self-registration (Sponsor link → approval → Complete Profile → activation) UI evidence WITHOUT Supabase:
 *  - the REAL public pages /join and /login (the browser's API calls are intercepted with page.route — nothing reaches a database);
 *  - the session-protected screens (/application, the pending-requests card, the associate profile) through dev-preview fixtures.
 * Every test keeps a screenshot (plus named full-page screenshots of each step) at 1280 / 768 / 375.
 *   npx playwright test -c playwright.onboarding.config.ts   -> test-evidence/onboarding/{report,screens,results.json}
 * The database rules are proven by tests/db/associate-onboarding.test.ts. This is NOT actual-account UAT.
 */
const PORT = 3115;
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /onboarding\.spec\.ts/,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  workers: Number(process.env.ONBOARDING_E2E_WORKERS ?? 2),
  outputDir: "test-evidence/onboarding/artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/onboarding/report", open: "never" }],
    ["json", { outputFile: "test-evidence/onboarding/results.json" }],
  ],
  use: { baseURL: `http://localhost:${PORT}`, screenshot: "on", trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop-1280",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1280, height: 900 },
      },
    },
    {
      name: "tablet-768",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 768, height: 1024 },
      },
    },
    {
      name: "mobile-375",
      use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: process.env.ONBOARDING_E2E_REUSE === "1",
    timeout: 300_000,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      // placeholders on purpose: this suite must never reach a real Supabase project
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-placeholder-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "e2e-placeholder-service-key",
      SESSION_SECRET: "e2e-placeholder-session-secret-0123456789abcdef",
    },
  },
});
