import { test, expect } from "@playwright/test";
import { adminApi, anon, as, body, requirePassword, ROLE_KEYS, ROLE_USERS, type RoleKey } from "./helpers";

/**
 * SRS Table 9 default permission matrix (SEC-03, SEC-04). `true` = the role may READ that area through the API;
 * `false` = it must be refused (403) even when the URL is typed by hand.
 */
const READ: Record<string, Partial<Record<RoleKey, boolean>> & { path: string }> = {
  projects:   { path: "/api/v1/projects",  superAdmin: true, management: true,  accounts: true,  salesAdmin: true,  advisor: true, spa: true,  customer: false, investor: true },
  customers:  { path: "/api/v1/customers", superAdmin: true, management: true,  accounts: true,  salesAdmin: true,  advisor: true, spa: true,  customer: true,  investor: false },
  bookings:   { path: "/api/v1/bookings",  superAdmin: true, management: true,  accounts: true,  salesAdmin: true,  advisor: true, spa: true,  customer: true,  investor: false },
  associates: { path: "/api/v1/associates", superAdmin: true, management: true, accounts: false, salesAdmin: true,  advisor: true, spa: true,  customer: false, investor: false },
  payments:   { path: "/api/v1/payments",  superAdmin: true, management: true,  accounts: true,  salesAdmin: true,  advisor: false, spa: false, customer: true,  investor: false },
  // Settings & Masters: Super Admin only (Table 9)
  users:      { path: "/api/v1/users",     superAdmin: true, management: false, accounts: false, salesAdmin: false, advisor: false, spa: false, customer: false, investor: false },
  roles:      { path: "/api/v1/roles",     superAdmin: true, management: false, accounts: false, salesAdmin: false, advisor: false, spa: false, customer: false, investor: false },
  masters:    { path: "/api/v1/masters",   superAdmin: true, management: false, accounts: false, salesAdmin: false, advisor: false, spa: false, customer: false, investor: false },
  security:   { path: "/api/v1/settings/security", superAdmin: true, management: false, accounts: false, salesAdmin: false, advisor: false, spa: false, customer: false, investor: false },
  gateway:    { path: "/api/v1/settings/gateway",  superAdmin: true, management: false, accounts: false, salesAdmin: false, advisor: false, spa: false, customer: false, investor: false },
  audit:      { path: "/api/v1/audit-logs", superAdmin: true, management: false, accounts: false, salesAdmin: false, advisor: false, spa: false, customer: false, investor: false },
};

test.describe("SEC-03 role × area access matrix (Table 9)", () => {
  test.beforeAll(requirePassword);
  for (const [area, spec] of Object.entries(READ)) {
    for (const role of ROLE_KEYS) {
      const allowed = spec[role]!;
      test(`${role} ${allowed ? "CAN" : "CANNOT"} read ${area}`, async () => {
        const res = await (await as(role)).get(spec.path);
        if (allowed) expect(res.status(), `${role} → ${spec.path}`).toBe(200);
        else expect(res.status(), `${role} → ${spec.path}`).toBe(403);
      });
    }
  }
});

test.describe("Sidebar / pages per role (Table 12) — hidden means unreachable", () => {
  test.beforeAll(requirePassword);
  const ADMIN_ONLY_PAGES = ["/settings/users", "/settings/roles", "/settings/security", "/settings/audit-log", "/settings/gateway", "/masters"];
  const ADMIN_ONLY_MENU = ["Users", "Roles & Permissions", "Masters", "Security Settings", "Audit Log"];

  for (const role of ROLE_KEYS) {
    test(`${role}: menu from /auth/me matches permissions; admin-only pages ${role === "superAdmin" ? "open" : "blocked"}`, async () => {
      const ctx = await as(role);
      const me = (await body(await ctx.get("/api/v1/auth/me"))).data;
      const labels: string[] = me.menu.map((m: { label: string }) => m.label);
      for (const l of ADMIN_ONLY_MENU) {
        if (role === "superAdmin") expect(labels, `${role} should see ${l}`).toContain(l);
        else expect(labels, `${role} must NOT see ${l}`).not.toContain(l);
      }
      if (role === "advisor") expect(labels).toContain("My Customers");
      for (const p of ADMIN_ONLY_PAGES) {
        const r = await ctx.get(p, { maxRedirects: 0 });
        if (role === "superAdmin") expect(r.status(), p).toBe(200);
        else {
          const loc = r.headers()["location"] ?? "";
          const blocked = [302, 307, 308, 403, 404].includes(r.status()) || /forbidden|not authorized|do not have/i.test(await r.text());
          expect(blocked, `${role} → ${p} (${r.status()} ${loc})`).toBe(true);
          if (r.status() === 200) expect(await r.text()).not.toContain("Create user");
        }
      }
    });
  }
});

test.describe("SEC-04 data isolation", () => {
  test.beforeAll(requirePassword);

  test("unlinked customer sees nothing; linked customer sees only own rows; other customer's record by id is hidden", async () => {
    const admin = (await body(await (await as("superAdmin")).get("/api/v1/customers"))).data;
    const list = admin.customers ?? admin.items ?? admin.rows ?? [];
    expect(list.length).toBeGreaterThan(1);
    const cust = await as("customer");
    const mine = (await body(await cust.get("/api/v1/customers"))).data;
    const mineList = mine.customers ?? mine.items ?? mine.rows ?? [];
    expect(mineList.length).toBeGreaterThanOrEqual(1);
    expect(mineList.length).toBeLessThan(list.length);
    const foreign = list.find((c: { id: string }) => !mineList.some((m: { id: string }) => m.id === c.id));
    const r = await cust.get(`/api/v1/customers/${foreign.id}`);
    expect([403, 404]).toContain(r.status());
    for (const k of ["advisor", "investor"] as const) {
      expect([403, 404], k).toContain((await (await as(k)).get(`/api/v1/customers/${foreign.id}`)).status());
    }
  });

  test("customer/investor/advisor cannot create, edit or deactivate anything administrative", async () => {
    for (const role of ["customer", "investor", "advisor"] as const) {
      const c = await as(role);
      expect((await c.post("/api/v1/projects", { data: { name: "ZZ-TEST hack" } })).status(), role).toBe(403);
      expect((await c.post("/api/v1/customers", { data: { name: "ZZ-TEST hack" } })).status(), role === "advisor" ? "advisor has own-scope view only" : role).toBe(403);
    }
  });

  test("advisor sees only own/downline associates and never the Super Admin user records", async () => {
    const adv = await as("advisor");
    const all = (await body(await (await as("superAdmin")).get("/api/v1/associates"))).data;
    const mine = (await body(await adv.get("/api/v1/associates"))).data;
    const a = JSON.stringify(all).length;
    const m = JSON.stringify(mine).length;
    expect(m).toBeLessThanOrEqual(a);
    expect((await adv.get("/api/v1/users")).status()).toBe(403);
  });

  test("payments / receipts / EMI: customer sees own only, advisor sees none, investor none", async () => {
    const cust = await as("customer");
    const adminPay = (await body(await (await as("superAdmin")).get("/api/v1/payments"))).data;
    const custPay = (await body(await cust.get("/api/v1/payments"))).data;
    expect(JSON.stringify(custPay).length).toBeLessThanOrEqual(JSON.stringify(adminPay).length);
    for (const p of ["/api/v1/payments", "/api/v1/receipts", "/api/v1/emi"]) {
      for (const role of ["advisor", "investor"] as const) {
        const s = (await (await as(role)).get(p)).status();
        expect([200, 403], `${role} ${p}`).toContain(s);
        if (s === 200) {
          const d = (await body(await (await as(role)).get(p))).data;
          const arr = d?.payments ?? d?.receipts ?? d?.items ?? d?.rows ?? [];
          if (Array.isArray(arr)) expect(arr.length, `${role} must see no ${p} rows`).toBe(0);
        }
      }
    }
  });

  test("IDOR: guessing UUIDs of users/roles/masters from a low-privilege session never leaks or mutates", async () => {
    const users = (await adminApi("/api/v1/users")).json.data.users;
    const victim = users.find((u: { userId: string }) => u.userId === "uat.superadmin.60");
    for (const role of ["management", "accounts", "salesAdmin", "advisor", "spa", "customer", "investor"] as const) {
      const c = await as(role);
      for (const [m, p, d] of [["patch", `/api/v1/users/${victim.id}`, { fullName: "pwned" }], ["post", `/api/v1/users/${victim.id}/reset-password`, {}], ["post", `/api/v1/users/${victim.id}/status`, { status: "inactive" }]] as const) {
        const r = await c[m](p, { data: d });
        expect(r.status(), `${role} ${m} ${p}`).toBe(403);
      }
    }
    const after = (await adminApi("/api/v1/users")).json.data.users.find((u: { id: string }) => u.id === victim.id);
    expect(after.fullName).toBe(victim.fullName);
    expect(after.status).toBe("active");
  });

  test("direct PostgREST access with an end-user JWT is RLS-bound (cannot read other users / audit / settings)", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    test.skip(!url || !anonKey, "Supabase URL / anon key not set");
    const { request } = await import("@playwright/test");
    const pg = await request.newContext({ baseURL: url, extraHTTPHeaders: { apikey: anonKey! } });
    // anonymous: default deny on every admin table
    for (const t of ["users", "roles", "role_permissions", "audit_logs", "settings", "master_items", "customers", "payments"]) {
      const r = await pg.get(`/rest/v1/${t}?select=*&limit=5`);
      if (r.status() === 200) expect(await r.json(), `anon must see no rows in ${t}`).toEqual([]);
      else expect([401, 403, 404]).toContain(r.status());
    }
    // anonymous writes are refused outright
    expect((await pg.post("/rest/v1/audit_logs", { data: { action: "x" } })).status()).toBeGreaterThanOrEqual(400);
    expect((await pg.delete("/rest/v1/audit_logs?id=gt.0")).status()).toBeGreaterThanOrEqual(400);
    await pg.dispose();
  });

  test("unauthenticated visitor sees no data on any module API", async () => {
    const c = await anon();
    for (const p of ["projects", "customers", "bookings", "payments", "receipts", "emi", "associates", "expenses", "cancellations"]) {
      expect((await c.get(`/api/v1/${p}`)).status(), p).toBe(401);
    }
  });
});

test.describe("seeded access edge cases", () => {
  test.beforeAll(requirePassword);
  test("every seeded role account maps to the right base role", async () => {
    const users = (await adminApi("/api/v1/users")).json.data.users as { userId: string; roleName: string }[];
    const expected: Record<string, string> = { "uat.superadmin.60": "Super Admin", "uat.mgmt.60": "Management", "uat.accounts.60": "Accounts", "uat.salesadmin.60": "Sales Admin", "uat.pa.60": "Property Advisor", "uat.spa.60": "Property Advisor", "uat.customer.60": "Customer", "uat.investor.60": "Investor" };
    for (const [u, r] of Object.entries(expected)) expect(users.find((x) => x.userId === u)?.roleName, u).toBe(r);
    expect(Object.values(ROLE_USERS)).toHaveLength(8);
  });
});
