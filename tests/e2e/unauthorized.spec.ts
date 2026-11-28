import { expect, test } from "@playwright/test";

/** Runs without Supabase: anonymous visitors must be turned away server-side (proxy + page/API guards). */
const PROTECTED_PAGES = [
  "/dashboard",
  "/settings/users",
  "/settings/roles",
  "/masters",
  "/customers",
  "/bookings",
  "/payments",
  "/online-payments",
  "/expenses",
  "/expenses/new",
  "/expenses/11111111-1111-4111-8111-111111111111",
  "/online-payments/new",
  "/online-payments/11111111-1111-4111-8111-111111111111",
  "/emi",
  "/emi/new",
  "/emi/red-approvals",
  "/cancellations",
  "/settings/gateway",
  "/cancellations/new",
  "/cancellations/11111111-1111-4111-8111-111111111111",
  "/receipts",
  "/receipts/11111111-1111-4111-8111-111111111111",
  "/payments/new",
  "/payments/11111111-1111-4111-8111-111111111111",
  "/customers/11111111-1111-4111-8111-111111111111/ledger",
  "/bookings/reservations",
  "/bookings/new",
  "/bookings/11111111-1111-4111-8111-111111111111",
  "/customers/11111111-1111-4111-8111-111111111111",
  "/projects",
  "/plots",
  "/plots/layout",
  "/plots/status-board",
  "/projects/11111111-1111-4111-8111-111111111111",
  "/plots/11111111-1111-4111-8111-111111111111",
  "/settings/security",
  "/settings/audit-log",
  "/change-password",
];

test.describe("unauthorized route rejection", () => {
  for (const path of PROTECTED_PAGES) {
    test(`page ${path} redirects an anonymous visitor to /login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login(\?|$)/);
      await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
    });
  }

  for (const [method, path] of [
    ["GET", "/api/v1/users"],
    ["GET", "/api/v1/roles"],
    ["GET", "/api/v1/masters"],
    ["GET", "/api/v1/customers"],
    ["POST", "/api/v1/customers"],
    ["GET", "/api/v1/customers/11111111-1111-4111-8111-111111111111/documents"],
    [
      "GET",
      "/api/v1/customers/11111111-1111-4111-8111-111111111111/documents/22222222-2222-4222-8222-222222222222/access",
    ],
    ["GET", "/api/v1/receipts"],
    ["GET", "/api/v1/receipts/11111111-1111-4111-8111-111111111111"],
    ["GET", "/api/v1/receipts/11111111-1111-4111-8111-111111111111/pdf"],
    ["POST", "/api/v1/payments/11111111-1111-4111-8111-111111111111/receipt"],
    ["GET", "/api/v1/emi"],
    ["POST", "/api/v1/emi/schedules"],
    ["GET", "/api/v1/emi/schedules/11111111-1111-4111-8111-111111111111"],
    ["GET", "/api/v1/emi/red-approvals"],
    ["POST", "/api/v1/emi/red-approvals/11111111-1111-4111-8111-111111111111/approve"],
    ["POST", "/api/v1/emi/red-approvals/11111111-1111-4111-8111-111111111111/reject"],
    ["GET", "/api/v1/payments"],
    ["POST", "/api/v1/payments"],
    ["GET", "/api/v1/cancellations"],
    ["GET", "/api/v1/settings/gateway"],
    ["PUT", "/api/v1/settings/gateway"],
    ["POST", "/api/v1/cancellations"],
    ["GET", "/api/v1/cancellations/11111111-1111-4111-8111-111111111111"],
    ["POST", "/api/v1/cancellations/11111111-1111-4111-8111-111111111111/approve"],
    ["POST", "/api/v1/cancellations/11111111-1111-4111-8111-111111111111/withdraw"],
    ["POST", "/api/v1/cancellations/11111111-1111-4111-8111-111111111111/execute"],
    ["POST", "/api/v1/cancellations/11111111-1111-4111-8111-111111111111/refunds"],
    ["GET", "/api/v1/expenses"],
    ["POST", "/api/v1/expenses"],
    ["GET", "/api/v1/expenses/11111111-1111-4111-8111-111111111111"],
    ["POST", "/api/v1/pg/orders"],
    ["POST", "/api/v1/pg/callback"],
    ["POST", "/api/v1/pg/dev/fake"],
    ["GET", "/api/v1/pg/transactions"],
    ["GET", "/api/v1/pg/transactions/11111111-1111-4111-8111-111111111111"],
    ["POST", "/api/v1/pg/transactions/11111111-1111-4111-8111-111111111111/recheck"],
    ["GET", "/api/v1/payments/11111111-1111-4111-8111-111111111111"],
    ["GET", "/api/v1/customers/11111111-1111-4111-8111-111111111111/ledger"],
    ["GET", "/api/v1/bookings"],
    ["POST", "/api/v1/bookings/reserve"],
    ["GET", "/api/v1/bookings/11111111-1111-4111-8111-111111111111"],
    ["POST", "/api/v1/bookings/11111111-1111-4111-8111-111111111111/confirm"],
    ["POST", "/api/v1/bookings/11111111-1111-4111-8111-111111111111/release"],
    ["GET", "/api/v1/projects"],
    ["POST", "/api/v1/projects"],
    ["GET", "/api/v1/plots/status-board"],
    ["GET", "/api/v1/projects/11111111-1111-4111-8111-111111111111/plots"],
    ["PATCH", "/api/v1/plots/11111111-1111-4111-8111-111111111111"],
    ["GET", "/api/v1/settings/security"],
    ["GET", "/api/v1/audit-logs"],
    ["GET", "/api/v1/auth/me"],
    ["POST", "/api/v1/users"],
    ["POST", "/api/v1/auth/heartbeat"],
  ] as const) {
    test(`${method} ${path} answers 401 JSON without a session`, async ({ request }) => {
      const res = await request.fetch(path, {
        method,
        data: method === "POST" ? {} : undefined,
        headers: { Origin: "http://localhost:3101" },
      });
      expect(res.status()).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
      expect(res.headers()["cache-control"]).toContain("no-store");
    });
  }

  test("the gateway webhook is public (no session) but fails closed: not configured -> 503, and it never answers 401 / redirects", async ({
    request,
  }) => {
    const res = await request.post("/api/v1/pg/webhook", {
      data: "{}",
      headers: { "x-razorpay-signature": "00", "x-razorpay-event-id": "evt_1" },
    });
    expect(res.status()).toBe(503);
    expect((await res.json()).error.code).toBe("GATEWAY_NOT_CONFIGURED");
    expect(res.headers()["cache-control"]).toContain("no-store");
  });

  test("the webhook with a huge body and the callback without a session are refused cheaply: not configured -> 503 (no body work), callback -> 401 (no body read)", async ({
    request,
  }) => {
    const huge = "x".repeat(2_000_000);
    const hook = await request.post("/api/v1/pg/webhook", {
      data: huge,
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": "00",
        "x-razorpay-event-id": "evt_1",
      },
    });
    expect(hook.status()).toBe(503);
    const cb = await request.post("/api/v1/pg/callback", {
      data: huge,
      headers: { "content-type": "application/json", Origin: "http://localhost:3101" },
    });
    expect(cb.status()).toBe(401);
  });

  test("the root URL sends an anonymous visitor to /login", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
  });

  test("cross-origin mutation is refused (CSRF) before any work happens", async ({ request }) => {
    const res = await request.post("/api/v1/auth/login", {
      data: { userId: "x", password: "y" },
      headers: { Origin: "https://evil.example" },
    });
    expect(res.status()).toBe(403);
  });
});
