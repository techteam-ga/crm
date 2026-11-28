import { defineConfig, devices } from "@playwright/test";

/** Evidence for the notification panel + profile menu responsiveness (fixture preview shell; no login needed). Needs `npm run dev`. */
export default defineConfig({
  testDir: "./tests/e2e/ui-changes",
  testMatch: /topbar-menus\.spec\.ts/,
  timeout: 90_000,
  workers: 1,
  retries: 0,
  outputDir: "test-results/topbar-menus",
  reporter: [["list"], ["json", { outputFile: "test-evidence/topbar-menus/results.json" }]],
  use: {
    baseURL: process.env.UI_BASE_URL ?? "http://localhost:3000",
    navigationTimeout: 90_000,
    ...devices["Desktop Chrome"],
    channel: "chrome",
  },
});
