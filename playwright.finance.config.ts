import base from "./playwright.config";
import { defineConfig } from "@playwright/test";

/**
 * Finance evidence run (docs/FINANCE_TEST_EVIDENCE.md). Same projects (desktop 1280 / tablet 768 / mobile) and dev-preview fixtures as the base
 * config, but ONLY tests/e2e/finance, with a screenshot, a video and a trace kept for EVERY test.
 * Fixture-driven: nothing real is read or written (this is NOT actual-account UAT). Own port + build dir so it never collides with another run.
 *
 *   npm run test:e2e:finance
 */
const PORT = 3111;
const ws = base.webServer as { env?: Record<string, string> };

export default defineConfig({
  ...base,
  testDir: "./tests/e2e/finance",
  testMatch: /.*\.spec\.ts/,
  testIgnore: undefined,
  // Dev-preview pages are server-rendered on every request and every test keeps a video + trace: give them room, and do not
  // flood a shared machine (set FINANCE_E2E_WORKERS to change).
  timeout: 240_000,
  workers: Number(process.env.FINANCE_E2E_WORKERS ?? 2),
  expect: { timeout: 60_000 },
  outputDir: "test-results/finance-evidence",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-results/finance-report", open: "never" }],
    ["json", { outputFile: "test-results/finance-results.json" }],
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
    // FINANCE_E2E_REUSE=1 reuses a dev server that is already warm on the port (faster local re-runs); CI starts a fresh one.
    reuseExistingServer: process.env.FINANCE_E2E_REUSE === "1",
    timeout: 240_000,
    env: { ...(ws.env ?? {}), NEXT_DIST_DIR: ".next-e2e" },
  },
});
