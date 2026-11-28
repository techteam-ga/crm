import { defineConfig, devices } from "@playwright/test";

/**
 * Sales & Sales Team (Week 4 / 4B–4H) real-stack suite. Runs a LOCAL Next dev server against the hosted Supabase DEV project (the one the UAT accounts in
 * test_credentials.md live in; the migrations 20270131…20270307 must be applied there first) and logs in with those accounts through the real login API.
 *   npm run test:e2e:sales        -> tests/e2e/sales/*.spec.ts at 1280 / 768 / 375
 * Evidence: screenshots + traces + HTML report + JSON under test-evidence/. Data created by the suite is prefixed `ZZ-QA` (nothing is hard-deleted).
 */
for (const f of [".env", ".env.local"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* file absent */
  }
}
const PORT = 3103;
process.env.STAGING_URL = process.env.STAGING_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e/sales",
  testMatch: /.*\.spec\.ts/,
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  outputDir: "test-evidence/artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/report", open: "never" }],
    ["json", { outputFile: "test-evidence/results.json" }],
  ],
  use: { baseURL: process.env.STAGING_URL, screenshot: "on", trace: "retain-on-failure" },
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
  webServer: process.env.STAGING_URL?.startsWith(`http://localhost:${PORT}`)
    ? {
        command: `npx next dev -p ${PORT}`,
        url: `http://localhost:${PORT}/login`,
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
