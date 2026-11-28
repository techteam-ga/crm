import { defineConfig, devices } from "@playwright/test";

/**
 * Commission module evidence suite (Commission Statement, Incentives, Payouts, Payout detail, Investors, Commission Rules), REAL ACCOUNTS:
 * a local `next dev` (own port + build dir) against the Supabase project in .env, logged in through the real login API as each of the 8 UAT
 * roles in user_credentials.txt. Every screen is captured per role and per viewport (1280 / 768 / 375) under test-evidence/commission/.
 * SAFE ON SHARED DATA: nothing is written. Every mutation (generate / verify / approve / payable / paid / reject, add / verify investor, rule and
 * setting saves) is either sent with a random id (permission proof: 403 before any database work) or intercepted in the browser so the exact
 * payload can be asserted without touching the data.
 *   npx playwright test -c playwright.commission.config.ts
 * Recommended for evidence (faster, no dev-compile timeouts), a production build on its own port and dist dir:
 *   NEXT_DIST_DIR=.next-e2e npx next build
 *   NEXT_DIST_DIR=.next-e2e LOGIN_RATE_LIMIT_MAX=1000 npx next start -p 3122
 *   COMMISSION_BASE_URL=http://localhost:3122 npx playwright test -c playwright.commission.config.ts
 * Evidence: test-evidence/commission/<NN-screen>/<role>/<viewport>/<NN-step>.png + INDEX.md (cleared at the start of every run).
 * Once migration 20270601100000 is on the target database, add COMMISSION_MIGRATION_APPLIED=1 so Accounts seeing “—” fails instead of annotating.
 */
for (const f of [".env", ".env.local"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* absent */
  }
}
const PORT = 3121;
const BASE = process.env.COMMISSION_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e/commission",
  testMatch: /.*\.spec\.ts/,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/commission-artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/commission/html-report", open: "never" }],
    ["json", { outputFile: "test-evidence/commission/results.json" }],
    ["./tests/e2e/commission/evidence-index.ts"],
  ],
  // empty the evidence folder first, so every screenshot under it belongs to this run
  globalSetup: "./tests/e2e/commission/evidence-setup.ts",
  use: { baseURL: BASE, trace: "off", navigationTimeout: 180_000, actionTimeout: 30_000 },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } },
    },
    {
      name: "tablet",
      testMatch: /0[2-6]-.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 768, height: 1024 } },
    },
    {
      name: "mobile",
      testMatch: /0[2-6]-.*\.spec\.ts/,
      use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: process.env.COMMISSION_BASE_URL
    ? undefined
    : {
        command: `npx next dev -p ${PORT}`,
        url: `${BASE}/login`,
        reuseExistingServer: true,
        timeout: 300_000,
        env: {
          ...(process.env as Record<string, string>),
          NEXT_DIST_DIR: ".next-e2e",
          LOGIN_RATE_LIMIT_MAX: "1000",
        },
      },
});
