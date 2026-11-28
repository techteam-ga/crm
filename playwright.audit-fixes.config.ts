import { defineConfig, devices } from "@playwright/test";

/**
 * Audit-fix evidence suite (docs/AUDIT_2026-11-24_USER_FLOWS.md, reports in docs/audit-fixes/).
 * REAL ACCOUNTS against the Supabase project in .env (logins from git-ignored user_credentials.txt).
 * Requires the audit-fix migrations to be applied to that database first.
 *   NEXT_DIST_DIR=.next-e2e npx next build
 *   NEXT_DIST_DIR=.next-e2e LOGIN_RATE_LIMIT_MAX=1000 npx next start -p 3131
 *   AUDIT_BASE_URL=http://localhost:3131 npx playwright test -c playwright.audit-fixes.config.ts
 * Evidence: test-evidence/audit-fixes/<goal>/<role>/<viewport>/NN-step.png
 */
for (const f of [".env", ".env.local"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* absent */
  }
}
const PORT = 3131;
const BASE = process.env.AUDIT_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e/audit-fixes",
  testMatch: /.*\.spec\.ts/,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/audit-fixes-artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/audit-fixes/html-report", open: "never" }],
    ["json", { outputFile: "test-evidence/audit-fixes/results.json" }],
  ],
  use: { baseURL: BASE, trace: "retain-on-failure", navigationTimeout: 180_000, actionTimeout: 30_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } } },
    {
      name: "tablet",
      grep: /@responsive/,
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 768, height: 1024 } },
    },
    { name: "mobile", grep: /@responsive/, use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 375, height: 812 } } },
  ],
  webServer: process.env.AUDIT_BASE_URL
    ? undefined
    : {
        command: `npx next dev -p ${PORT}`,
        url: `${BASE}/login`,
        reuseExistingServer: true,
        timeout: 300_000,
        env: { ...(process.env as Record<string, string>), NEXT_DIST_DIR: ".next-e2e", LOGIN_RATE_LIMIT_MAX: "1000" },
      },
});
