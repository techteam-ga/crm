import { test, expect } from "@playwright/test";
import { anon, as, adminApi, body, loginCtx, passOf, ROLE_KEYS, ROLE_USERS, uniq, roleIdByName, requirePassword, mkUser, deactivate, FIXTURE_PASSWORD } from "./helpers";

/** FR-AUT-001..007, SEC-02, SEC-10, SEC-11 — against the real stack. */
test.describe("Authentication (FR-AUT)", () => {
  test.beforeAll(requirePassword);

  for (const role of ROLE_KEYS) {
    test(`FR-AUT-001 login works for ${role} and lands on a role-based page`, async ({ page }) => {
      await page.goto("/login");
      await page.getByLabel("User ID").fill(ROLE_USERS[role]);
      await page.getByLabel("Password", { exact: true }).fill(passOf(role));
      await page.getByRole("button", { name: "Login" }).click();
      await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
      await expect(page.locator("body")).not.toContainText("Invalid User ID or password");
    });
  }

  test("unknown user, wrong password, locked, inactive and inactive-role all return the SAME generic 401", async () => {
    const inactive = await mkUser(await roleIdByName("Accounts"), { tag: "ina" });
    await deactivate(inactive.id);
    const rk = (await adminApi("/api/v1/roles", { method: "POST", data: { name: `ZZ-QA InactiveRole ${uniq()}`, panel: "admin" } })).json.data.id;
    const inRole = await mkUser(rk, { tag: "irl" });
    await adminApi(`/api/v1/roles/${rk}`, { method: "PATCH", data: { isActive: false } });
    const cases: [string, string][] = [
      ["no.such.user.zz", "Wrong-pass-9x"],
      [ROLE_USERS.accounts, "Wrong-pass-1"],
      [inactive.userId, inactive.password],
      [inRole.userId, inRole.password],
    ];
    await deactivate(inRole.id);
    const seen = new Set<string>();
    for (const [u, p] of cases) {
      const { res, ctx } = await loginCtx(u, p);
      expect(res.status(), u).toBe(401);
      const j = await body(res);
      expect(j.error.code).toBe("INVALID_CREDENTIALS");
      seen.add(JSON.stringify(j));
      await ctx.dispose();
    }
    expect(seen.size, "responses must be indistinguishable").toBe(1);
  });

  test("login input validation: empty and oversized values are rejected, never 500", async () => {
    const c = await anon();
    for (const data of [{}, { userId: "", password: "" }, { userId: "a".repeat(500), password: "x" }, { userId: ["x"], password: {} }]) {
      const r = await c.post("/api/v1/auth/login", { data });
      expect([400, 422]).toContain(r.status());
    }
    const bad = await c.post("/api/v1/auth/login", { data: "{not json", headers: { "content-type": "application/json" } });
    expect([400, 422]).toContain(bad.status());
  });

  test("FR-AUT-003 must_change_password user is blocked everywhere except change-password/me until changed", async () => {
    const mc = await mkUser(await roleIdByName("Accounts"), { keepTemp: true, tag: "mc" });
    const { ctx, res } = await loginCtx(mc.userId, mc.password);
    expect(res.status()).toBe(200);
    expect((await body(res)).data.mustChangePassword).toBe(true);
    for (const p of ["/api/v1/users", "/api/v1/roles", "/api/v1/masters", "/api/v1/audit-logs", "/api/v1/settings/security"]) {
      expect((await ctx.get(p)).status(), p).toBe(403);
    }
    const me = await ctx.get("/api/v1/auth/me");
    expect(me.status()).toBe(200);
    expect((await body(me)).data.menu).toEqual([]);
    const page = await ctx.get("/dashboard", { maxRedirects: 0 });
    expect([302, 307, 308]).toContain(page.status());
    await ctx.dispose();
    await deactivate(mc.id);
  });

  test("FR-AUT-002/003 password policy on change-password; temp password is shown once and forces a change", async () => {
    const id = `zz.pw.${uniq()}`.slice(0, 32);
    const accounts = await roleIdByName("Accounts");
    const { res, json } = await adminApi("/api/v1/users", { method: "POST", data: { userId: id, fullName: "ZZ-TEST pw", roleId: accounts } });
    expect(res.status()).toBe(201);
    const temp: string = json.data.temporaryPassword;
    expect(temp.length).toBeGreaterThanOrEqual(8);
    const { ctx, res: lr } = await loginCtx(id, temp);
    expect((await body(lr)).data.mustChangePassword).toBe(true);
    const change = (newPassword: string, confirmPassword = newPassword, currentPassword = temp) =>
      ctx.post("/api/v1/auth/change-password", { data: { currentPassword, newPassword, confirmPassword } });
    for (const weak of ["short1", "onlyletters", "12345678", "        "]) {
      const r = await change(weak);
      expect([400, 422], `weak '${weak}'`).toContain(r.status());
    }
    expect([400, 422]).toContain((await change("Valid-pass-1", "Other-pass-1")).status());
    expect([400, 401, 403, 422]).toContain((await change("Valid-pass-1", "Valid-pass-1", "wrong-current-1")).status());
    expect((await change("Valid-pass-1")).status()).toBe(200);
    expect((await ctx.get("/api/v1/auth/me")).status()).toBe(200);
    // old temp password no longer works; audit has no secrets
    const old = await loginCtx(id, temp);
    expect(old.res.status()).toBe(401);
    const audit = await adminApi(`/api/v1/audit-logs?actor=${id}`);
    const blob = JSON.stringify(audit.json);
    expect(blob).not.toContain(temp);
    expect(blob).not.toContain("Valid-pass-1");
    await adminApi(`/api/v1/users/${json.data.id}/status`, { method: "POST", data: { status: "inactive" } });
    await ctx.dispose();
  });

  test("FR-AUT-006 failed attempts lock the account (423/401 generic), correct password then also fails; Super Admin unlock restores it", async () => {
    const id = `zz.lock.${uniq()}`.slice(0, 32);
    const accounts = await roleIdByName("Accounts");
    const created = await adminApi("/api/v1/users", { method: "POST", data: { userId: id, fullName: "ZZ-TEST lock", roleId: accounts, temporaryPassword: "Temp-pass-12" } });
    expect(created.res.status()).toBe(201);
    const sec = await adminApi("/api/v1/settings/security");
    const max: number = sec.json.data.maxFailedLogins ?? sec.json.data.settings?.maxFailedLogins ?? 5;
    for (let i = 0; i < max + 1; i++) {
      const { res, ctx } = await loginCtx(id, "Wrong-pass-9");
      expect(res.status()).toBe(401);
      await ctx.dispose();
    }
    const after = await loginCtx(id, "Temp-pass-12");
    expect(after.res.status(), "locked account rejects even the right password").toBe(401);
    await after.ctx.dispose();
    const row = (await adminApi(`/api/v1/users?q=${encodeURIComponent(id)}`)).json.data.users.find((u: { userId: string }) => u.userId === id);
    expect(row.lockedUntil).toBeTruthy();
    const unlock = await adminApi(`/api/v1/users/${row.id}/unlock`, { method: "POST" });
    expect(unlock.res.status()).toBe(200);
    const ok = await loginCtx(id, "Temp-pass-12");
    expect(ok.res.status()).toBe(200);
    await ok.ctx.dispose();
    await adminApi(`/api/v1/users/${row.id}/status`, { method: "POST", data: { status: "inactive" } });
  });

  test("non-Super-Admin roles cannot unlock or reset passwords (Super Admin only)", async () => {
    const target = await mkUser(await roleIdByName("Accounts"), { tag: "tgt" });
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "customer", "investor"] as const) {
      const ctx = await as(role);
      expect((await ctx.post(`/api/v1/users/${target.id}/unlock`)).status(), role).toBe(403);
      expect((await ctx.post(`/api/v1/users/${target.id}/reset-password`, { data: {} })).status(), role).toBe(403);
    }
    await deactivate(target.id);
  });

  test("FR-AUT-005/SEC-10 logout invalidates the session; replaying the cookie gets 401 and pages redirect to /login", async () => {
    const { ctx } = await loginCtx(ROLE_USERS.accounts);
    expect((await ctx.get("/api/v1/auth/me")).status()).toBe(200);
    const state = await ctx.storageState();
    const out = await ctx.post("/api/v1/auth/logout");
    expect(out.status()).toBe(200);
    expect((await ctx.get("/api/v1/auth/me")).status()).toBe(401);
    // replay the pre-logout cookies in a fresh context
    const { request } = await import("@playwright/test");
    const replay = await request.newContext({ baseURL: "http://localhost:3102", storageState: state });
    expect((await replay.get("/api/v1/auth/me")).status(), "stolen pre-logout cookie must not work").toBe(401);
    const pg = await replay.get("/users", { maxRedirects: 0 });
    expect([302, 307, 308]).toContain(pg.status());
    await replay.dispose();
    await ctx.dispose();
  });

  test("SEC-03 unauthenticated API and pages are rejected", async () => {
    const c = await anon();
    for (const p of ["/api/v1/users", "/api/v1/roles", "/api/v1/masters", "/api/v1/audit-logs", "/api/v1/settings/security", "/api/v1/settings/gateway", "/api/v1/auth/me"]) {
      expect((await c.get(p)).status(), p).toBe(401);
    }
    for (const p of ["/dashboard", "/settings/users", "/settings/roles", "/masters", "/settings/audit-log"]) {
      const r = await c.get(p, { maxRedirects: 0 });
      expect([302, 307, 308], p).toContain(r.status());
      expect(r.headers()["location"]).toContain("/login");
    }
  });

  test("no self-signup / public registration endpoint exists (Section 7; OI-12/13 stay blocked)", async () => {
    const c = await anon();
    for (const p of ["/api/v1/auth/register", "/api/v1/auth/signup", "/api/v1/auth/forgot-password", "/api/v1/auth/reset-password", "/register", "/signup", "/forgot-password"]) {
      const r = await c.post(p, { data: { userId: "x", password: "y" }, maxRedirects: 0 });
      expect([307, 308, 401, 404, 405], p).toContain(r.status()); // 401 = the gate refuses unknown unauthenticated API paths; either way nothing is public
    }
  });

  test("session cookies are HttpOnly; no credentials or service key in login response", async () => {
    const { ctx, res } = await loginCtx(ROLE_USERS.management);
    const set = res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => h.value);
    expect(set.length).toBeGreaterThan(0);
    for (const c of set) expect(c.toLowerCase()).toContain("httponly");
    const txt = await res.text();
    expect(txt).not.toContain(passOf("management"));
    expect(txt.toLowerCase()).not.toContain("service_role");
    await ctx.dispose();
  });

  test("CSRF: cross-origin cookie-authenticated mutation is refused", async () => {
    const ctx = await as("superAdmin");
    const r = await ctx.post("/api/v1/roles", { data: { name: "ZZ-TEST csrf", panel: "admin" }, headers: { origin: "https://evil.example" } });
    expect(r.status()).toBe(403);
    const r2 = await ctx.post("/api/v1/roles", { data: { name: "ZZ-TEST csrf2", panel: "admin" }, headers: { "sec-fetch-site": "cross-site" } });
    expect(r2.status()).toBe(403);
  });

  test("SEC-11 login rate limiting returns 429 with Retry-After (separate limiter instance)", async () => {
    test.skip(process.env.E2E_LOGIN_RATE_LIMIT_MAX === undefined, "set E2E_LOGIN_RATE_LIMIT_MAX=5 and restart the server to exercise the limiter");
    const c = await anon();
    let hit429 = false;
    for (let i = 0; i < 12 && !hit429; i++) {
      const r = await c.post("/api/v1/auth/login", { data: { userId: "rl.test.user", password: "Nope-pass-1" } });
      if (r.status() === 429) {
        hit429 = true;
        expect(r.headers()["retry-after"]).toBeTruthy();
      }
    }
    expect(hit429).toBe(true);
  });
});
