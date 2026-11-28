import { defineConfig, devices } from "@playwright/test";

/**
 * Sales & Sales Team UI evidence WITHOUT Supabase: runs tests/e2e/sales-preview.spec.ts against the dev-preview fixtures at 1280 / 768 / 375.
 *   npm run test:e2e:sales-preview   -> screenshots, traces, HTML report and JSON under test-evidence/preview/
 */
const PORT = 3104;
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /sales-preview\.spec\.ts/,
  timeout: 60_000,
  fullyParallel: true,
  workers: 2,
  outputDir: "test-evidence/preview/artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-evidence/preview/report", open: "never" }],
    ["json", { outputFile: "test-evidence/preview/results.json" }],
  ],
  use: { baseURL: `http://localhost:${PORT}`, screenshot: "on", trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1280, height: 900 } },
    },
    {
      name: "tablet-768",
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 768, height: 1024 } },
    },
    {
      name: "mobile-375",
      use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 375, height: 812 } },
    },
  ],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 300_000,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "e2e-placeholder-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "e2e-placeholder-service-key",
      SESSION_SECRET: process.env.SESSION_SECRET ?? "e2e-placeholder-session-secret-0123456789abcdef",
    },
  },
});
