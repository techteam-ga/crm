import { defineConfig, devices } from "@playwright/test";

/** Evidence for the top-bar / sidebar clean-up and the Associates page check. Credentials come from the file named in UAT_CREDS_FILE (never committed). */
const BASE = process.env.UI_BASE_URL ?? "http://localhost:3000";
export default defineConfig({
  testDir: "./tests/e2e/ui-changes",
  timeout: 120_000,
  workers: 1,
  retries: 0,
  outputDir: "test-results/ui-changes",
  reporter: [["list"], ["json", { outputFile: "test-evidence/ui-changes/results.json" }]],
  use: { baseURL: BASE, navigationTimeout: 90_000 },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
