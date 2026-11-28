import { defineConfig, devices } from "@playwright/test";

/**
 * Sales Team module — UI + security evidence against the REAL stack (local `next dev` → hosted Supabase DEV) with the uat.* logins from the
 * git-ignored user_credentials.txt.
 *   npx playwright test -c playwright.sales-team-ui.config.ts
 *   (SALES_UI_BASE_URL=http://localhost:3120 to reuse a running dev server)
 * Screenshots: test-evidence/sales-team/<viewport>/<NN>-<screen>-<role>-<state>.png ; HTML report + JSON alongside.
 */
for (const f of [".env", ".env.local"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* file absent */
  }
}
const PORT = 3120;
const BASE = process.env.SALES_UI_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e/sales-team-ui",
  testMatch: /.*\.spec\.ts/,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  outputDir: "test-evidence/sales-team/artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/sales-team/html-report", open: "never" }],
    ["json", { outputFile: "test-evidence/sales-team/results.json" }],
  ],
  use: {
    baseURL: BASE,
    trace: "retain-on-failure",
    navigationTimeout: 120_000,
    actionTimeout: 30_000,
  },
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
  webServer: BASE.startsWith(`http://localhost:${PORT}`)
    ? {
        command: `npx next dev -p ${PORT}`,
        url: `${BASE}/login`,
        reuseExistingServer: true,
        timeout: 240_000,
        env: {
          ...(process.env as Record<string, string>),
          NEXT_DIST_DIR: ".next-e2e",
          LOGIN_RATE_LIMIT_MAX: "500",
        },
      }
    : undefined,
});
