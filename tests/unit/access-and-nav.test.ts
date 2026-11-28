import { describe, expect, it } from "vitest";
import { buildAccess, can, hasAction, scopeOf, type Access } from "@/lib/permissions";
import { NAV_REGISTRY, pageAllowed, visibleNav } from "@/lib/nav";
import { createSettingsCache, parseSecuritySettings } from "@/server/settings/security";

const grant = (
  module_key: string,
  v = true,
  a = false,
  e = false,
  d = false,
  data_scope = "all",
) => ({
  module_key,
  can_view: v,
  can_add: a,
  can_edit: e,
  can_delete: d,
  data_scope,
});
const superAdmin: Access = buildAccess(true, [], []);
const none: Access = buildAccess(false, [], []);

describe("permission evaluation (server-side; no role names anywhere)", () => {
  it("the protected system role has implicit full access", () => {
    expect(can(superAdmin, "anything", "delete")).toBe(true);
    expect(scopeOf(superAdmin, "plots")).toBe("all");
    expect(hasAction(superAdmin, "emi_red.approve")).toBe(true);
  });
  it("other roles hold exactly what they were granted", () => {
    const a = buildAccess(
      false,
      [
        grant("masters", true, true, false, false),
        grant("customers", true, false, false, false, "own"),
      ],
      ["payout.verify"],
    );
    expect(can(a, "masters", "view")).toBe(true);
    expect(can(a, "masters", "add")).toBe(true);
    expect(can(a, "masters", "edit")).toBe(false);
    expect(can(a, "plots", "view")).toBe(false);
    expect(scopeOf(a, "customers")).toBe("own");
    expect(scopeOf(a, "plots")).toBeNull();
    expect(hasAction(a, "payout.verify")).toBe(true);
    expect(hasAction(a, "payout.approve")).toBe(false);
  });
  it("no scope is reported for a module the role cannot view", () => {
    expect(scopeOf(buildAccess(false, [grant("masters", false)], []), "masters")).toBeNull();
  });
  it("self_downline is carried but not resolved (Week 4)", () => {
    expect(
      scopeOf(
        buildAccess(false, [grant("associates", true, false, false, false, "self_downline")], []),
        "associates",
      ),
    ).toBe("self_downline");
  });
});

describe("permission-driven navigation (SRS §8; D-2 panels)", () => {
  const keys = (a: Access, panel: "admin" | "advisor" | "customer" | "investor") =>
    visibleNav(a, panel).map((n) => n.key);

  it("Super Admin sees every Week-1 menu", () => {
    expect(keys(superAdmin, "admin")).toEqual([
      "dashboard",
      "notifications",
      "customers",
      "projects",
      "plots",
      "cancellations",
      "payments",
      "online_payments",
      "expenses",
      "receipts",
      "ledger",
      "refunds",
      "outstanding",
      "emi",
      "associates",
      "team",
      "sponsor",
      "sales",
      "career",
      "commissions",
      "incentives",
      "payouts",
      "investors",
      "commission_rules",
      "reports",
      "users",
      "roles",
      "masters",
      "security",
      "gateway",
      "penalty",
      "audit",
    ]);
  });
  it("roles without settings access see no settings menus; plot viewers also get Projects and Plots (Table 9 / Table 12)", () => {
    const mgmt = buildAccess(false, [grant("plots"), grant("reports", true, true, true, true)], []);
    // Reports (Phase 5) now ships: the admin panel shows it for anyone holding reports.view (each report is then gated by its own action).
    expect(keys(mgmt, "admin")).toEqual(["dashboard", "projects", "plots", "reports"]);
    expect(keys(mgmt, "advisor")).toEqual(["dashboard", "projects", "plots"]);
    const crm = buildAccess(false, [grant("customers")], []);
    expect(keys(crm, "admin")).toEqual(["dashboard", "customers"]);
    expect(keys(crm, "customer")).toEqual(["dashboard"]); // the customer panel never gets the staff Customers menu
    expect(keys(mgmt, "investor")).toEqual(["dashboard", "projects", "plots"]);
    expect(keys(mgmt, "customer")).toEqual(["dashboard"]); // customers have no plot inventory access
    expect(keys(none, "admin")).toEqual(["dashboard"]);
  });
  it("advisor / customer / investor panels never show the admin settings family, even if granted", () => {
    const sneaky = buildAccess(
      false,
      [grant("settings_users"), grant("settings_roles"), grant("settings_audit_log")],
      [],
    );
    for (const panel of ["advisor", "customer", "investor"] as const)
      expect(keys(sneaky, panel)).toEqual(["dashboard"]);
  });
  it("a delegated admin sees only the menus they hold view access to", () => {
    const delegate = buildAccess(false, [grant("settings_roles"), grant("settings_audit_log")], []);
    expect(keys(delegate, "admin")).toEqual(["dashboard", "roles", "audit"]);
  });
  it("hides the Bookings tab from every panel while the route stays registered", () => {
    for (const panel of ["admin", "advisor", "investor", "customer"] as const)
      expect(keys(superAdmin, panel)).not.toContain("bookings");
    expect(NAV_REGISTRY.find((n) => n.key === "bookings")?.hidden).toBe(true);
  });
  it("lists only pages that exist (no fake future modules)", () => {
    expect(NAV_REGISTRY.map((n) => n.href).sort()).toEqual(
      [
        "/associates",
        "/bookings",
        "/cancellations",
        "/career",
        "/commissions",
        "/customers",
        "/dashboard",
        "/emi",
        "/expenses",
        "/incentives",
        "/investors",
        "/ledger",
        "/masters",
        "/my/bookings",
        "/my/emi",
        "/my/pay",
        "/my/payments",
        "/my/receipts",
        "/notifications",
        "/online-payments",
        "/outstanding",
        "/payments",
        "/payouts",
        "/plots",
        "/projects",
        "/receipts",
        "/refunds",
        "/reports",
        "/sales",
        "/settings/audit-log",
        "/settings/commission-rules",
        "/settings/gateway",
        "/settings/late-penalty",
        "/settings/roles",
        "/settings/security",
        "/settings/users",
        "/team",
        "/team/sponsor",
      ].sort(),
    );
  });
  it("page access needs BOTH the permission and the admin panel", () => {
    const a = buildAccess(false, [grant("settings_users")], []);
    expect(pageAllowed(a, "admin", "settings_users")).toBe(true);
    expect(pageAllowed(a, "customer", "settings_users")).toBe(false);
    expect(pageAllowed(none, "admin", "settings_users")).toBe(false);
  });
});

describe("security settings parsing and caching", () => {
  const rows = [
    { key: "security.session_timeout_minutes", value: 30, is_placeholder: false },
    { key: "security.max_failed_logins", value: 5, is_placeholder: false },
    { key: "security.lockout_minutes", value: 15, is_placeholder: true },
    { key: "security.password_min_length", value: 8, is_placeholder: false },
  ];
  it("parses the four values and the placeholder flag", () => {
    expect(parseSecuritySettings(rows)).toEqual({
      sessionTimeoutMinutes: 30,
      maxFailedLogins: 5,
      lockoutMinutes: 15,
      passwordMinLength: 8,
      lockoutIsPlaceholder: true,
    });
  });
  it("fails closed on missing or invalid values", () => {
    expect(() => parseSecuritySettings(rows.slice(1))).toThrow(/session_timeout/);
    expect(() => parseSecuritySettings([{ ...rows[0], value: "30" }, ...rows.slice(1)])).toThrow();
    expect(() => parseSecuritySettings([{ ...rows[0], value: 0 }, ...rows.slice(1)])).toThrow();
    expect(() => parseSecuritySettings([{ ...rows[0], value: 1.5 }, ...rows.slice(1)])).toThrow();
  });
  it("caches for the TTL and refreshes after invalidation", async () => {
    let t = 0;
    let loads = 0;
    const cache = createSettingsCache(
      async () => (loads++, parseSecuritySettings(rows)),
      1000,
      () => t,
    );
    await cache.get();
    await cache.get();
    expect(loads).toBe(1);
    t = 1500;
    await cache.get();
    expect(loads).toBe(2);
    cache.invalidate();
    await cache.get();
    expect(loads).toBe(3);
  });
});
