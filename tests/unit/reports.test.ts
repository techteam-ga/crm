// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAccess, type Access } from "@/lib/permissions";
import {
  canViewReport,
  isReportType,
  quickActions,
  REPORT_TYPES,
  visibleReports,
} from "@/lib/reports";
import { reconcileSchema, reportQuerySchema } from "@/lib/schemas";
import { gatewayEnvStatus, GATEWAY_ENV } from "@/server/gateway/configuration";
import { testGatewayConnection } from "@/server/gateway/health";

/** Phase 5 (G14 + G15): report visibility is permission based, dashboards are gated, the gateway test never leaks or fakes anything. */
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const view = (module_key: string, scope = "all") => ({
  module_key, can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: scope,
});
const add = (module_key: string) => ({ ...view(module_key), can_add: true });
const A = {
  system: buildAccess(true, [], []),
  management: buildAccess(
    false,
    ["reports", "accounts", "commission_payout", "bookings"].map((m) => view(m)),
    ["report.financial", "report.payout", "report.sales"],
  ),
  accounts: buildAccess(
    false,
    ["reports", "accounts", "commission_payout", "bookings"].map((m) => view(m)),
    ["report.financial", "report.payout"],
  ),
  salesAdmin: buildAccess(false, ["reports", "accounts", "bookings"].map((m) => view(m)), ["report.sales"]),
  advisor: buildAccess(false, [view("bookings", "own"), view("commission_payout", "own")], []),
  customer: buildAccess(false, [view("accounts", "own"), view("bookings", "own")], []),
  investor: buildAccess(false, [view("plots")], []),
  noAction: buildAccess(false, ["reports", "accounts"].map((m) => view(m)), []),
} satisfies Record<string, Access>;

describe("report visibility (permissions, never role names)", () => {
  it("the Super Admin sees every report", () => {
    expect(visibleReports(A.system).map((r) => r.key)).toEqual([...REPORT_TYPES]);
  });
  it("Management sees all five", () => {
    expect(visibleReports(A.management)).toHaveLength(5);
  });
  it("Accounts sees Collection / Outstanding / Accounts / Payout but not Sales & Inventory", () => {
    expect(visibleReports(A.accounts).map((r) => r.key)).toEqual(["collection", "outstanding", "accounts", "payout"]);
  });
  it("Sales Admin sees only Sales & Inventory (it holds accounts.view but not report.financial)", () => {
    expect(visibleReports(A.salesAdmin).map((r) => r.key)).toEqual(["sales"]);
    expect(canViewReport(A.salesAdmin, "collection")).toBe(false);
  });
  it("Advisor, Customer and Investor see no report; reports.view alone is not enough without the report action", () => {
    for (const a of [A.advisor, A.customer, A.investor, A.noAction]) expect(visibleReports(a)).toEqual([]);
  });
  it("a report also needs view on the module whose data it reads", () => {
    const x = buildAccess(false, [view("reports")], ["report.financial"]);
    expect(canViewReport(x, "collection")).toBe(false);
  });
  it("only the five known report types are accepted", () => {
    expect(isReportType("collection")).toBe(true);
    expect(isReportType("../../etc")).toBe(false);
    expect(isReportType("team")).toBe(false);
  });
});

describe("Quick Actions (BRD 8.3) are gated by permission", () => {
  it("shows only the actions the viewer can add", () => {
    const keys = (a: Access) => quickActions(a).map((q) => q.key);
    expect(keys(A.system)).toEqual(["add_customer", "create_booking", "record_payment", "generate_receipt", "add_plot"]);
    expect(keys(buildAccess(false, [add("accounts")], []))).toEqual(["record_payment", "generate_receipt"]);
    expect(keys(A.management)).toEqual([]);
    expect(keys(A.customer)).toEqual([]);
  });
});

describe("request schemas", () => {
  it("report query: optional filters, dates must be ISO, page defaults to 1, unknown keys are dropped", () => {
    expect(reportQuerySchema.parse({}).page).toBe(1);
    expect(reportQuerySchema.safeParse({ from: "31/10/2026" }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ project: "not-a-uuid" }).success).toBe(false);
    expect(Object.keys(reportQuerySchema.parse({ q: "a", evil: "1" }))).not.toContain("evil");
  });
  it("reconcile takes a 3..500 character note and nothing else", () => {
    expect(reconcileSchema.safeParse({ note: "ok" }).success).toBe(false);
    expect(reconcileSchema.safeParse({ note: "Matches settlement" }).success).toBe(true);
    expect(reconcileSchema.safeParse({ note: "x".repeat(501) }).success).toBe(false);
    expect(Object.keys(reconcileSchema.parse({ note: "Matches", amount: 5, status: "success" }))).toEqual(["note"]);
  });
});

describe("gateway environment status and Test Connection (G15)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("reports set / not set only: no secret value, prefix or length ever appears", () => {
    const env = {
      [GATEWAY_ENV.adapter]: "razorpay",
      [GATEWAY_ENV.keyId]: "rzp_test_ABCDEFG",
      [GATEWAY_ENV.keySecret]: "SECRET-VALUE-123",
    };
    const out = gatewayEnvStatus(env);
    expect(out.find((e) => e.name === GATEWAY_ENV.keySecret)).toEqual({ name: GATEWAY_ENV.keySecret, set: true, secret: true });
    expect(out.find((e) => e.name === GATEWAY_ENV.webhookSecret)?.set).toBe(false);
    const s = JSON.stringify(out);
    for (const v of ["rzp_test_ABCDEFG", "SECRET-VALUE-123", "rzp_", "SECRET-VALUE"]) expect(s).not.toContain(v);
  });
  it("the FAKE adapter passes the local self-check", async () => {
    vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", "fake");
    vi.stubEnv("NODE_ENV", "test");
    const r = await testGatewayConnection();
    expect(r.ok).toBe(true);
    expect(r.adapter).toBe("fake");
    expect(r.checks.every((c) => c.ok)).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/secret|key_id|fake_key/i);
  });
  it("nothing configured, or the real adapter selected (not built), FAILS with a reason: never a made-up success", async () => {
    vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", "");
    expect(await testGatewayConnection({})).toMatchObject({ ok: false, adapter: "none" });
    vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", "razorpay");
    const r = await testGatewayConnection({ PAYMENT_GATEWAY_ADAPTER: "razorpay" });
    expect(r).toMatchObject({ ok: false, adapter: "razorpay" });
    expect(r.message).toMatch(/not available/);
  });
  it("makes no external call and the route is permission + audit gated", () => {
    const h = strip(read("src/server/gateway/health.ts"));
    expect(h).not.toMatch(/\bfetch\(|axios|node:https?|razorpay\.com|require\(["']razorpay/i);
    const r = strip(read("src/app/api/v1/settings/gateway/test/route.ts"));
    expect(r).toMatch(/permission: \{ module: "settings_gateway", action: "edit" \}/);
    expect(r).toContain("rpc_audit_gateway_test");
  });
});

describe("route and source guarantees", () => {
  it("report routes check the per-report permission, use the caller's RLS-scoped client and never the service role for data", () => {
    for (const f of ["src/app/api/v1/reports/[type]/route.ts", "src/app/api/v1/reports/[type]/export/route.ts"]) {
      const s = strip(read(f));
      expect(s).toContain("canViewReport(session.access, type)");
      expect(s).toContain("session.db");
      expect(s).not.toMatch(/createSupabaseAdminClient|service_role/);
    }
    expect(read("src/app/api/v1/reports/[type]/export/route.ts")).toContain("exportResponse");
    for (const f of ["src/server/services/reports.ts", "src/server/exports/reports.ts"])
      expect(strip(read(f))).not.toMatch(/createSupabaseAdminClient|service_role/);
  });
  it("the reconcile route needs the existing action payment.reconcile and a note-only body", () => {
    const s = strip(read("src/app/api/v1/pg/transactions/[id]/reconcile/route.ts"));
    expect(s).toContain('hasAction(session.access, "payment.reconcile")');
    expect(s).toContain("reconcileSchema");
  });
  it("the dashboard APIs exist and are panel scoped; no role name is hard-coded in the new code", () => {
    expect(read("src/app/api/v1/dashboard/admin/route.ts")).toContain('"admin"');
    expect(read("src/app/api/v1/dashboard/advisor/route.ts")).toContain('"advisor"');
    const code = [
      "src/lib/reports.ts",
      "src/server/services/reports.ts",
      "src/server/gateway/health.ts",
      "src/components/features/reports/reports-view.tsx",
      "src/components/features/dashboard/admin-finance.tsx",
    ]
      .map((f) => strip(read(f)))
      .join("\n");
    expect(code).not.toMatch(/(role\.name|roleName)\s*[!=]==?\s*["']/);
    expect(code).not.toMatch(/["'](Super Admin|Management|Sales Admin|Property Advisor)["']/);
  });
  it("Reports is visible to admin users even before report permissions are configured", () => {
    expect(read("src/lib/nav.ts")).toMatch(/key: "reports"[\s\S]*?href: "\/reports"[\s\S]*?panels: \["admin"\]/);
  });
});
