// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Panel } from "@/lib/constants";
import { pageAllowed, visibleNav } from "@/lib/nav";
import { CUSTOMER_PANELS } from "@/lib/customers";
import { PLOT_PANELS } from "@/lib/plots";
import { buildAccess, can, type Access } from "@/lib/permissions";
import { login } from "@/server/auth/login-service";
import type { Session, SessionState } from "@/server/auth/session";
import { asUser, createUser, freshDb, ROLE_NAMES } from "./helpers";
import { createFakeAuth, pgliteAuthRepo, type FakeAuth } from "./flow-support";

/**
 * Week-1 role matrix: for each of the seven seeded role foundations — login/landing panel, visible navigation,
 * forbidden pages, API authorisation (real route handlers, real access loaded from the seeded database) and database
 * authorisation. Uses seed defaults only. self_downline is NOT treated as implemented hierarchy; no future module is faked.
 */
const state = vi.hoisted(() => ({ current: { status: "anonymous" } as unknown }));
vi.mock("@/server/auth/session", () => ({ loadSession: async () => state.current }));

const PANEL: Record<string, Panel> = {
  "Super Admin": "admin",
  Management: "admin",
  Accounts: "admin",
  "Sales Admin": "admin",
  "Property Advisor": "advisor",
  Customer: "customer",
  Investor: "investor",
};
const WEEK1_PAGES = [
  "settings_users",
  "settings_roles",
  "masters",
  "settings_security",
  "settings_audit_log",
];

let db: PGlite;
let auth: FakeAuth;
const ids: Record<string, string> = {};
const access: Record<string, Access> = {};

async function loadAccess(role: string): Promise<Access> {
  return asUser(db, ids[role], async (q) => {
    const r = (
      await q("select r.is_system from users u join roles r on r.id = u.role_id where u.id = $1", [
        ids[role],
      ])
    ).rows[0];
    const g = (
      await q(
        "select module_key, can_view, can_add, can_edit, can_delete, data_scope from role_permissions where role_id = (select role_id from users where id = $1)",
        [ids[role]],
      )
    ).rows;
    const a = (
      await q(
        "select action_key from role_action_grants where role_id = (select role_id from users where id = $1)",
        [ids[role]],
      )
    ).rows;
    return buildAccess(
      r.is_system as boolean,
      g as never,
      a.map((x) => x.action_key as string),
    );
  });
}

const sessionFor = (role: string, mustChange = false): SessionState => ({
  status: "ok",
  session: {
    authUserId: ids[role],
    userId: role.toLowerCase().replace(/\s+/g, "."),
    fullName: role,
    role: { id: "r", name: role, panel: PANEL[role], isSystem: role === "Super Admin" },
    mustChangePassword: mustChange,
    access: access[role],
    timeoutMinutes: 30,
    db: {} as never,
  } as Session,
});

beforeAll(async () => {
  db = await freshDb();
  auth = createFakeAuth(db);
  for (const role of ROLE_NAMES) {
    ids[role] = await createUser(db, {
      userId: role.toLowerCase().replace(/\s+/g, ".") + ".t",
      role,
    });
    auth.link(
      ids[role],
      `${role.replace(/\s+/g, "")}@users.signature.invalid`,
      "Passw0rd-" + role.length,
    );
  }
  await db.query("update users set must_change_password = false");
  for (const role of ROLE_NAMES) access[role] = await loadAccess(role);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(async () => {
  await db.close();
});

describe.each(ROLE_NAMES)("role matrix — %s", (role) => {
  const isSA = role === "Super Admin";

  it("can sign in, lands in its own panel, and is not forced to change password once cleared", async () => {
    const deps = auth.deps(pgliteAuthRepo(db));
    const r = await login(
      deps,
      {
        userId: role.toLowerCase().replace(/\s+/g, ".") + ".t",
        password: "Passw0rd-" + role.length,
      },
      { ip: null, userAgent: null },
    );
    expect(r).toMatchObject({ ok: true, redirectTo: "/dashboard" });
    const rec = await deps.repo.recordSuccess(ids[role], { ip: null, userAgent: null });
    expect(rec).toMatchObject({ ok: true, panel: PANEL[role] });
  });

  it("sees only the navigation its grants and panel allow (no fake future modules)", () => {
    const all = visibleNav(access[role], PANEL[role]).map((n) => n.key);
    // Week 4 sales-team menus (4B–4H) and the finance list menus added in Phase 1 have their own tests; this one pins the Week 1-3 menu set.
    const LATER = ["team", "sponsor", "sales", "career", "commissions", "incentives", "payouts", "investors", "commission_rules", "ledger", "refunds"];
    const keys = all.filter((k) => !LATER.includes(k));
    if (isSA) expect(all).toEqual(expect.arrayContaining(["team", "sponsor", "sales", "career", "commissions", "incentives", "payouts", "investors", "commission_rules"]));
    else if (role === "Customer") expect(all).toEqual(["dashboard"]);
    else if (role === "Investor") expect(all).toEqual(["dashboard", "projects", "plots", "investors"]);
    if (isSA)
      expect(keys).toEqual([
        "dashboard",
        "customers",
        "projects",
        "plots",
        "bookings",
        "cancellations",
        "payments",
        "online_payments",
        "expenses",
        "receipts",
        "emi",
        "associates",
        "users",
        "roles",
        "masters",
        "security",
        "gateway",
        "audit",
      ]);
    // Bookings (Milestone 7): View for Management/Accounts/Advisor(own), Full for Sales Admin; Investor only if granted; none for Customer panel.
    // Table 9: plots are View for Management/Accounts/Advisor/Investor, Full for Sales Admin, none for Customer; Customer CRM is
    // View/Full for staff and "own" for Advisor (menu shown, list stays empty until the booking/associate relationship exists);
    // the Customer panel has no Customers menu (portal = Week 5); Settings & Masters stay Super-Admin-only.
    else if (role === "Customer") expect(keys).toEqual(["dashboard"]);
    else if (role === "Investor") expect(keys).toEqual(["dashboard", "projects", "plots"]);
    // Payments / Online Payments / Receipts / EMI (Week 3, modules accounts + online_payments + emi: the Advisor's emi grant is scope own and her panel has no EMI menu): Management / Accounts / Sales Admin hold it (view or more); the Advisor holds NO accounts grant.
    else if (role === "Property Advisor")
      // 4A: associates view (scope self_downline -> own linked profile only), worded "My Associate Profile"
      expect(keys).toEqual([
        "dashboard",
        "customers",
        "projects",
        "plots",
        "bookings",
        "associates",
      ]);
    else
      expect(keys).toEqual([
        "dashboard",
        "customers",
        "projects",
        "plots",
        "bookings",
        "cancellations", // 3D: module bookings; the page itself additionally needs accounts.view (RLS)
        "payments",
        "online_payments",
        // Project Expenses (3F-A1, PROVISIONAL grants CD-16d): Management view, Accounts view + add; Sales Admin holds none
        ...(role === "Sales Admin" ? [] : ["expenses"]),
        "receipts",
        "emi",
        // 4A Associate Directory: Table 9 "Associates & Team" View for Management and Sales Admin; Accounts holds none
        ...(role === "Accounts" ? [] : ["associates"]),
      ]);
  });

  it("the Advisor's customers menu is worded 'My Customers' (SRS Table 12)", () => {
    const item = visibleNav(access[role], PANEL[role]).find((n) => n.key === "customers");
    if (role === "Property Advisor") expect(item?.label).toBe("My Customers");
    else if (item) expect(item.label).toBe("Customers");
  });

  it("customer pages: allowed where the customers module is viewable and the panel is staff (admin / advisor)", () => {
    expect(pageAllowed(access[role], PANEL[role], "customers", CUSTOMER_PANELS)).toBe(
      !["Customer", "Investor"].includes(role),
    );
  });

  it("plot pages: allowed exactly where the plots module is viewable and the panel may browse inventory", () => {
    expect(pageAllowed(access[role], PANEL[role], "plots", PLOT_PANELS)).toBe(role !== "Customer");
  });

  it("is refused every Week-1 page it should not see (server page guard rule)", () => {
    for (const m of WEEK1_PAGES) expect(pageAllowed(access[role], PANEL[role], m)).toBe(isSA);
  });

  it("holds no hierarchy semantics: self_downline is data only", () => {
    if (isSA) return;
    const downline = Object.values(access[role].grants).filter((g) => g.scope === "self_downline");
    // Only the advisor foundation carries it (associates / career) and it is never resolved in Week 1.
    expect(downline.length > 0).toBe(role === "Property Advisor");
  });

  it("database authorisation: reads only its own user/role rows, no settings or audit data (unless Super Admin)", async () => {
    await asUser(db, ids[role], async (q) => {
      const n = async (s: string) => Number((await q(s)).rows[0].n);
      expect(await n("select count(*) n from users")).toBe(isSA ? ROLE_NAMES.length : 1);
      expect(await n("select count(*) n from settings")).toBe(isSA ? 8 : 0);
      expect(await n("select count(*) n from ranks")).toBe(9);
    });
  });
});

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Route = {
  label: string;
  method: Method;
  load: () => Promise<
    Record<
      string,
      (r: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>
    >
  >;
  params?: Record<string, string>;
  body?: unknown;
  need: "super" | "any-signed-in" | string;
  action?: "view" | "add" | "edit" | "delete";
};
const U = "11111111-1111-4111-8111-111111111111";
const routes: Route[] = [
  {
    label: "users list",
    method: "GET",
    load: () => import("@/app/api/v1/users/route"),
    need: "settings_users",
  },
  {
    label: "users create",
    method: "POST",
    load: () => import("@/app/api/v1/users/route"),
    need: "settings_users",
    body: { userId: "new.user", fullName: "N", roleId: U },
  },
  {
    label: "users edit",
    method: "PATCH",
    load: () => import("@/app/api/v1/users/[id]/route"),
    params: { id: U },
    need: "settings_users",
    body: { fullName: "X" },
  },
  {
    label: "users status",
    method: "POST",
    load: () => import("@/app/api/v1/users/[id]/status/route"),
    params: { id: U },
    need: "settings_users",
    body: { status: "inactive" },
  },
  {
    label: "users reset-password",
    method: "POST",
    load: () => import("@/app/api/v1/users/[id]/reset-password/route"),
    params: { id: U },
    need: "super",
    body: {},
  },
  {
    label: "users unlock",
    method: "POST",
    load: () => import("@/app/api/v1/users/[id]/unlock/route"),
    params: { id: U },
    need: "super",
    body: {},
  },
  {
    label: "roles list",
    method: "GET",
    load: () => import("@/app/api/v1/roles/route"),
    need: "settings_roles",
  },
  {
    label: "roles create",
    method: "POST",
    load: () => import("@/app/api/v1/roles/route"),
    need: "settings_roles",
    body: { name: "New Role", panel: "admin" },
  },
  {
    label: "roles edit",
    method: "PATCH",
    load: () => import("@/app/api/v1/roles/[id]/route"),
    params: { id: U },
    need: "settings_roles",
    body: { name: "Renamed" },
  },
  {
    label: "roles delete",
    method: "DELETE",
    load: () => import("@/app/api/v1/roles/[id]/route"),
    params: { id: U },
    need: "settings_roles",
  },
  {
    label: "permissions read",
    method: "GET",
    load: () => import("@/app/api/v1/roles/[id]/permissions/route"),
    params: { id: U },
    need: "settings_roles",
  },
  {
    label: "permissions save",
    method: "PUT",
    load: () => import("@/app/api/v1/roles/[id]/permissions/route"),
    params: { id: U },
    need: "settings_roles",
    body: { grid: [], actions: [] },
  },
  {
    label: "permission registry",
    method: "GET",
    load: () => import("@/app/api/v1/permissions/modules/route"),
    need: "settings_roles",
  },
  {
    label: "security read",
    method: "GET",
    load: () => import("@/app/api/v1/settings/security/route"),
    need: "settings_security",
  },
  {
    label: "security save",
    method: "PUT",
    load: () => import("@/app/api/v1/settings/security/route"),
    need: "settings_security",
    body: {
      sessionTimeoutMinutes: 30,
      maxFailedLogins: 5,
      lockoutMinutes: 15,
      passwordMinLength: 8,
    },
  },
  {
    label: "audit list",
    method: "GET",
    load: () => import("@/app/api/v1/audit-logs/route"),
    need: "settings_audit_log",
  },
  {
    label: "masters types",
    method: "GET",
    load: () => import("@/app/api/v1/masters/route"),
    need: "masters",
  },
  {
    label: "masters ranks",
    method: "GET",
    load: () => import("@/app/api/v1/masters/ranks/route"),
    need: "masters",
  },
  {
    label: "masters items",
    method: "GET",
    load: () => import("@/app/api/v1/masters/[type]/route"),
    params: { type: "customer_source" },
    need: "masters",
  },
  {
    label: "masters create",
    method: "POST",
    load: () => import("@/app/api/v1/masters/[type]/route"),
    params: { type: "payment_mode" },
    need: "masters",
    body: { label: "Cash" },
  },
  {
    label: "masters update",
    method: "PATCH",
    load: () => import("@/app/api/v1/masters/[type]/[id]/route"),
    params: { type: "payment_mode", id: U },
    need: "masters",
    body: { isActive: false },
  },
  {
    label: "me",
    method: "GET",
    load: () => import("@/app/api/v1/auth/me/route"),
    need: "any-signed-in",
  },
  {
    label: "heartbeat",
    method: "POST",
    load: () => import("@/app/api/v1/auth/heartbeat/route"),
    need: "any-signed-in",
    body: undefined,
  },
];

async function call(r: Route) {
  const handlers = await r.load();
  const req = new NextRequest("http://localhost:3000/api/v1/x", {
    method: r.method,
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "content-type": "application/json",
    },
    body: r.body === undefined ? undefined : JSON.stringify(r.body),
  });
  return handlers[r.method](req, { params: Promise.resolve(r.params ?? {}) });
}

const actionFor = (r: Route): "view" | "add" | "edit" | "delete" =>
  r.action ??
  (r.method === "GET"
    ? "view"
    : r.method === "DELETE"
      ? "delete"
      : r.method === "POST" && !/status/.test(r.label)
        ? "add"
        : "edit");

describe.each(ROLE_NAMES)("API authorisation matrix — %s (real route handlers)", (role) => {
  const isSA = role === "Super Admin";
  it.each(routes.map((r) => [r.label, r] as const))("%s", async (_label, r) => {
    state.current = sessionFor(role);
    const res = await call(r);
    if (r.need === "any-signed-in") expect(res.status).toBe(200);
    else {
      const allowed = isSA || (r.need !== "super" && can(access[role], r.need, actionFor(r)));
      if (allowed)
        expect([401, 403]).not.toContain(res.status); // the gate passes; the stubbed db then fails (500) — fine here
      else {
        expect(res.status).toBe(403);
        expect((await res.json()).error.code).toBe("FORBIDDEN");
      }
    }
  });

  it("a user who must change their password is blocked from every protected endpoint except me/heartbeat", async () => {
    state.current = sessionFor(role, true);
    for (const r of routes) {
      const res = await call(r);
      if (r.need === "any-signed-in") expect(res.status).toBe(200);
      else expect(res.status, r.label).toBe(403);
      if (r.need !== "any-signed-in")
        expect((await res.json()).error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    }
  });
});

describe("unauthenticated, expired and unavailable sessions never reach a handler", () => {
  it.each([
    ["anonymous", 401, "UNAUTHENTICATED"],
    ["expired", 401, "SESSION_EXPIRED"],
    ["unavailable", 401, "UNAUTHENTICATED"],
  ] as const)("%s", async (status, http, code) => {
    state.current = { status };
    for (const r of routes) {
      const res = await call(r);
      expect(res.status, r.label).toBe(http);
      expect((await res.json()).error.code).toBe(code);
    }
  });
});
