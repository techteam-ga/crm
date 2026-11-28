import base from "./playwright.config";
import { defineConfig } from "@playwright/test";

/**
 * Customer portal + advisor own-scope evidence run (Finance Phase 4). Same projects (desktop 1280 / tablet 768 / mobile) and dev-preview fixtures as the
 * finance run, but ONLY the two Phase 4 specs, on its OWN port and build dir so it can run while another finance run is going.
 * Screenshot, video and trace are kept for EVERY test. Fixture-driven: NOT actual-account UAT.
 *
 *   npx playwright test -c playwright.portal.config.ts
 */
const PORT = 3113;
const ws = base.webServer as { env?: Record<string, string> };

export default defineConfig({
  ...base,
  testDir: "./tests/e2e/finance",
  testMatch: /(customer-portal|advisor-own)\.spec\.ts/,
  testIgnore: undefined,
  timeout: 240_000,
  workers: Number(process.env.FINANCE_E2E_WORKERS ?? 2),
  expect: { timeout: 60_000 },
  outputDir: "test-results/portal-evidence",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-results/portal-report", open: "never" }],
    ["json", { outputFile: "test-results/portal-results.json" }],
  ],
  use: {
    ...base.use,
    baseURL: `http://localhost:${PORT}`,
    screenshot: "on",
    video: "on",
    trace: "on",
  },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: process.env.FINANCE_E2E_REUSE === "1",
    timeout: 240_000,
    env: { ...(ws.env ?? {}), NEXT_DIST_DIR: ".next-e2e" },
  },
});
