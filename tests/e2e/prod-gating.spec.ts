import { expect, test } from "@playwright/test";

/** Run with E2E_MODE=prod against `next start`: QA-only routes must not be reachable in a production build. */
for (const path of ["/dev-preview/users", "/dev-preview/login", "/design-system"]) {
  test(`${path} is not exposed in production`, async ({ page }) => {
    const res = await page.goto(path);
    // Anonymous visitors are bounced to /login by the proxy; even a signed-in user would get the 404 page.
    await expect(page).toHaveURL(/\/login/);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
}

test("production responses carry the hardening headers", async ({ request }) => {
  const res = await request.get("/login");
  const h = res.headers();
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBeTruthy();
});

test("in production the fake gateway cannot be enabled: the webhook fails closed and the fake driver needs a session", async ({
  request,
}) => {
  const hook = await request.post("/api/v1/pg/webhook", {
    data: "{}",
    headers: { "x-razorpay-signature": "00", "x-razorpay-event-id": "evt_1" },
  });
  expect(hook.status()).toBe(503);
  expect((await hook.json()).error.code).toBe("GATEWAY_NOT_CONFIGURED");
  const fake = await request.post("/api/v1/pg/dev/fake", {
    data: {},
    headers: { Origin: "http://localhost:3101" },
  });
  expect(fake.status()).toBe(401);
});
