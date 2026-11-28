import { defineConfig, devices } from "@playwright/test";

/**
 * E2E foundation. Two kinds of tests:
 *  - RUNNABLE without Supabase (this config): unauthenticated-route rejection, login page, dev-preview fixtures for
 *    layout / keyboard / mobile-navigation checks, production gating of QA routes.
 *  - PENDING (skipped, never faked): journeys that need a real Supabase stack (tests/e2e/real-stack.spec.ts), enabled with
 *    REAL_SUPABASE_E2E=1 on a Docker machine after `npm run db:reset` + `npm run db:bootstrap-admin`.
 * Uses the locally installed Google Chrome (channel "chrome") so no browser download is required.
 *
 *   npm run test:e2e        -> against `next dev` (dev-preview fixtures available)
 *   npm run test:e2e:prod   -> against a production build (`next start`): QA routes must NOT be reachable
 */
const PORT = 3101;
const prod = process.env.E2E_MODE === "prod";
const env = {
  NEXT_DIST_DIR: ".next-e2e",
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "e2e-placeholder-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "e2e-placeholder-service-key",
  SESSION_SECRET: process.env.SESSION_SECRET ?? "e2e-placeholder-session-secret-0123456789abcdef",
};

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: prod ? /prod-gating\.spec\.ts/ : /.*\.spec\.ts/,
  testIgnore: prod ? undefined : /prod-gating\.spec\.ts/,
  timeout: 30_000,
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1280, height: 900 },
      },
    },
    {
      name: "tablet",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 768, height: 1024 },
      },
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 5"], channel: "chrome", viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    command: prod ? `npm run build && npx next start -p ${PORT}` : `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 240_000,
    env,
  },
});
