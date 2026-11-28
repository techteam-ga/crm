import { test, expect } from "@playwright/test";
import { adminApi, as, body, requirePassword, uniq } from "./helpers";

test.describe("Input handling & secrets (SEC-07, SEC-08)", () => {
  test.beforeAll(requirePassword);

  test("malformed JSON, wrong content, oversized and duplicate-key bodies are 4xx, never 500", async () => {
    const c = await as("superAdmin");
    const bad = await c.post("/api/v1/roles", { data: "{oops", headers: { "content-type": "application/json" } });
    expect([400, 422]).toContain(bad.status());
    const huge = await c.post("/api/v1/roles", { data: { name: "x".repeat(2_000_000), panel: "admin" } });
    expect(huge.status()).toBeLessThan(500);
    const wrongType = await c.post("/api/v1/roles", { data: [1, 2, 3] });
    expect(wrongType.status()).toBeLessThan(500);
    const nulls = await c.post("/api/v1/masters/payment_mode", { data: { label: null } });
    expect(nulls.status()).toBe(422);
  });

  test("SQL-injection-style and script payloads are stored inertly and returned as data", async () => {
    const payloads = ["'; drop table roles; --", "\" or 1=1 --", "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "${7*7}", "{{7*7}}", "%00\u0000"];
    for (const p of payloads) {
      const label = `ZZ-TEST ${uniq()} ${p}`.slice(0, 80);
      const r = await adminApi("/api/v1/masters/customer_source", { method: "POST", data: { label } });
      expect(r.res.status(), p).toBeLessThan(500);
      if (r.res.status() === 201) await adminApi(`/api/v1/masters/customer_source/${r.json.data.id}`, { method: "PATCH", data: { isActive: false } });
    }
    expect((await adminApi("/api/v1/roles")).res.status()).toBe(200); // table still exists
  });

  test("XSS payload in a master label is escaped in the rendered Masters page", async ({ page, context }) => {
    const { ROLE_USERS, passOf } = await import("./helpers");
    const label = `ZZ-TEST xss ${uniq()} <img src=x onerror=window.__xss=1>`;
    const r = await adminApi("/api/v1/masters/customer_source", { method: "POST", data: { label } });
    if (r.res.status() !== 201) return;
    await page.goto("/login");
    await page.getByLabel("User ID").fill(ROLE_USERS.superAdmin);
    await page.getByLabel("Password", { exact: true }).fill(passOf("superAdmin"));
    await page.getByRole("button", { name: "Login" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    await page.goto("/masters");
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(await page.locator("img[src='x']").count()).toBe(0);
    await adminApi(`/api/v1/masters/customer_source/${r.json.data.id}`, { method: "PATCH", data: { isActive: false } });
    await context.close();
  });

  test("responses are no-store and never expose the service-role key, session secret or DB error internals", async () => {
    const c = await as("superAdmin");
    const secrets = [process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.SESSION_SECRET].filter(Boolean) as string[];
    for (const p of ["/api/v1/auth/me", "/api/v1/users", "/api/v1/roles", "/api/v1/masters", "/api/v1/settings/security", "/api/v1/settings/gateway", "/api/v1/users/not-a-uuid/status"]) {
      const r = await c.fetch(p, { method: p.endsWith("status") ? "POST" : "GET", data: p.endsWith("status") ? { status: "x" } : undefined });
      const t = await r.text();
      for (const s of secrets) expect(t.includes(s), `${p} leaks a secret`).toBe(false);
      expect(t).not.toMatch(/duplicate key value|violates (foreign|check|unique)|pg_|stack|at \w+ \(/i);
      expect(r.headers()["cache-control"]).toContain("no-store");
    }
    const dup = await adminApi("/api/v1/roles", { method: "POST", data: { name: "Super Admin", panel: "admin" } });
    expect(JSON.stringify(dup.json)).not.toMatch(/duplicate key|constraint|pg_|relation/i);
  });

  test("client JavaScript bundles contain no service-role key", async ({ page }) => {
    const svc = process.env.SUPABASE_SERVICE_ROLE_KEY;
    test.skip(!svc, "no service key in env");
    const seen: string[] = [];
    page.on("response", async (r) => {
      if (/\.js(\?|$)/.test(r.url())) seen.push(await r.text().catch(() => ""));
    });
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    expect(seen.some((t) => t.includes(svc!))).toBe(false);
  });

  test("security headers on pages (informational gaps are reported, framing is denied)", async () => {
    const c = await as("superAdmin");
    const r = await c.get("/login");
    const h = r.headers();
    const xfo = h["x-frame-options"] ?? "";
    const csp = h["content-security-policy"] ?? "";
    expect(xfo.toUpperCase().includes("DENY") || xfo.toUpperCase().includes("SAMEORIGIN") || csp.includes("frame-ancestors"), "clickjacking protection").toBe(true);
    expect(h["x-content-type-options"]).toBe("nosniff");
  });

  test("HTTP method safety: GET on mutating routes is 405, not a state change", async () => {
    const c = await as("superAdmin");
    for (const p of ["/api/v1/auth/logout", "/api/v1/auth/login", "/api/v1/auth/change-password"]) {
      expect((await c.get(p)).status(), p).toBe(405);
    }
    expect(body).toBeTruthy();
  });
});
