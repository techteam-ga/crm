// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AssociateDetailView, AssociateListItem, RankRef } from "@/lib/associates";
import { NAV_REGISTRY, pageAllowed, visibleNav } from "@/lib/nav";
import { buildAccess } from "@/lib/permissions";
import {
  associateCreateSchema,
  associateListQuerySchema,
  associateLoginLinkSchema,
  associateUpdateSchema,
} from "@/lib/schemas";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/associates",
  useSearchParams: () => new URLSearchParams(),
}));
const { AssociatesView } = await import("@/components/features/associates/associates-view");
const { AssociateDetail } = await import("@/components/features/associates/associate-detail");

/** Week 4 / 4A — associate foundation: validation, navigation, rendered output and static guarantees. No database, no network. */
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const U = "11111111-1111-4111-8111-111111111111";

describe("validation (zod mirrors the database; the database is the authority)", () => {
  const ok = { fullName: "Asha", rankId: U, joiningDate: "2026-10-01", idempotencyKey: U };
  it("create needs name, rank, a real date and a request key; GST optional", () => {
    expect(associateCreateSchema.safeParse(ok).success).toBe(true);
    expect(associateCreateSchema.safeParse({ ...ok, gst: "27ABCDE1234F1Z0" }).success).toBe(true);
    expect(associateCreateSchema.safeParse({ ...ok, gst: "29ABC" }).success).toBe(false); // GSTIN format (UAT)
    expect(associateCreateSchema.safeParse({ ...ok, fullName: "  " }).success).toBe(false);
    expect(associateCreateSchema.safeParse({ ...ok, rankId: "PA" }).success).toBe(false);
    expect(associateCreateSchema.safeParse({ ...ok, joiningDate: "2026-02-30" }).success).toBe(
      false,
    );
    expect(associateCreateSchema.safeParse({ ...ok, gst: "x".repeat(21) }).success).toBe(false);
    expect(associateCreateSchema.safeParse({ ...ok, idempotencyKey: undefined }).success).toBe(
      false,
    );
  });
  it("a client can never supply the Associate Code, status, login or a sponsor at creation", () => {
    for (const extra of [
      { associateCode: "X" },
      { status: "inactive" },
      { userId: U },
      { sponsorCode: "S" },
    ])
      expect(associateCreateSchema.safeParse({ ...ok, ...extra }).success).toBe(false);
  });
  it("edit accepts only name, joining date and GST; rank, code, status and login are refused", () => {
    expect(associateUpdateSchema.safeParse({ fullName: "Bo" }).success).toBe(true);
    expect(associateUpdateSchema.safeParse({ gst: null }).success).toBe(true);
    expect(associateUpdateSchema.safeParse({}).success).toBe(false);
    for (const k of [{ rankId: U }, { associateCode: "X" }, { status: "inactive" }, { userId: U }])
      expect(associateUpdateSchema.safeParse({ fullName: "B", ...k }).success).toBe(false);
  });
  it("list query and login link", () => {
    expect(associateListQuerySchema.parse({}).page).toBe(1);
    expect(associateListQuerySchema.safeParse({ status: "deleted" }).success).toBe(false);
    expect(associateLoginLinkSchema.safeParse({ userId: null }).success).toBe(true);
    expect(associateLoginLinkSchema.safeParse({ userId: "x" }).success).toBe(false);
  });
});

describe("navigation: only the shipped Associate Directory, permission-gated", () => {
  const grant = (m: string) => ({
    module_key: m,
    can_view: true,
    can_add: false,
    can_edit: false,
    can_delete: false,
    data_scope: "all",
  });
  it("the associates module owns the Directory, Team Tree (P23) and Sponsor Code & Join (P24) entries; the public Join page is not in the menu", () => {
    const e = NAV_REGISTRY.filter((n) => n.module === "associates");
    expect(e.map((n) => n.href)).toEqual(["/associates", "/team", "/team/sponsor"]);
    expect(NAV_REGISTRY.map((n) => n.href)).not.toContain("/join");
  });
  it("shown to admin and advisor panels with associates.view; advisors see 'My Associate Profile'", () => {
    const a = buildAccess(false, [grant("associates")], []);
    expect(visibleNav(a, "admin").map((n) => n.label)).toContain("Associates");
    expect(visibleNav(a, "advisor").map((n) => n.label)).toContain("My Associate Profile");
    expect(visibleNav(a, "customer").map((n) => n.key)).not.toContain("associates");
    expect(visibleNav(a, "investor").map((n) => n.key)).not.toContain("associates");
    expect(
      visibleNav(buildAccess(false, [grant("accounts")], []), "admin").map((n) => n.key),
    ).not.toContain("associates");
    expect(pageAllowed(buildAccess(false, [], []), "admin", "associates")).toBe(false);
  });
});

const rank: RankRef = { id: "r", code: "SPA", name: "Senior Property Advisor", level: 2 };
const row: AssociateListItem = {
  id: "a1",
  associateCode: "DEV-ASC-000001",
  fullName: "Asha Menon",
  rank,
  joiningDate: "2026-04-01",
  status: "active",
  hasLogin: true,
  approvalStatus: "approved",
  sponsor: null,
  sponsorCode: null,
  mobile: null,
  email: null,
  profession: "Salaried",
};
const detail = (o: Partial<AssociateDetailView> = {}): AssociateDetailView => ({
  ...row,
  gst: null,
  aadhaar: null,
  pan: null,
  rejectReason: null,
  downlineCount: 0,
  createdAt: "2026-10-06T05:30:00Z",
  deactivatedAt: null,
  login: null,
  history: [
    {
      seq: 1,
      fromRank: null,
      toRank: rank,
      reason: "initial",
      effectiveAt: "2026-10-06T05:30:00Z",
    },
  ],
  ...o,
});
const dirHtml = (canAdd: boolean) =>
  renderToStaticMarkup(
    createElement(AssociatesView, {
      associates: [row],
      total: 1,
      pageSize: 25,
      filters: { page: 1 },
      ranks: [rank],
      addRanks: [rank],
      canAdd,
    }),
  );
const detHtml = (p: Partial<Parameters<typeof AssociateDetail>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(AssociateDetail, {
      associate: detail(),
      ranks: [],
      canEdit: false,
      canDeactivate: false,
      canManageLogin: false,
      linkableUsers: [],
      ...p,
    }),
  );

describe("rendered P22 screens", () => {
  it("the directory shows code, rank, sponsor, joining date, status and login state; no commission or sales column", () => {
    const h = dirHtml(true);
    for (const t of [
      "Associate Code",
      "Rank",
      "Sponsor",
      "Joining date",
      "Status",
      "Login",
      "DEV-ASC-000001",
      "SPA",
      "Add Associate",
    ])
      expect(h).toContain(t);
    expect(h).not.toMatch(/commission|payout|earning|sales total|incentive/i);
  });
  it("read-only callers get no Add Associate button", () => {
    expect(dirHtml(false)).not.toContain("Add Associate");
  });
  it("detail: rank history with the initial row; no actions for a read-only caller; no login section unless allowed", () => {
    const h = detHtml();
    expect(h).toContain("Rank history");
    expect(h).toContain("Initial rank");
    expect(h).not.toMatch(/>\s*Edit\s*</);
    expect(h).not.toContain("Deactivate");
    expect(h).not.toContain("Advisor login");
    expect(h).not.toMatch(/commission|earning|KYC|bank/i);
  });
  it("detail for a manager: Edit and Deactivate; the login card says linking creates nothing and grants nothing", () => {
    const h = detHtml({
      canEdit: true,
      canDeactivate: true,
      canManageLogin: true,
      linkableUsers: [{ id: "u", loginId: "ravi.k", fullName: "Ravi" }],
    });
    expect(h).toContain("Edit");
    expect(h).toContain("Deactivate");
    expect(h).toContain(
      "never creates a login and never changes the user&#x27;s role or permissions",
    );
    expect(h).toContain("ravi.k");
  });
  it("an inactive associate shows no Edit / Deactivate / Link, and says nothing was deleted", () => {
    const h = detHtml({
      associate: detail({ status: "inactive", deactivatedAt: "2026-10-05T10:00:00Z" }),
      canEdit: true,
      canDeactivate: true,
      canManageLogin: true,
      linkableUsers: [{ id: "u", loginId: "ravi.k", fullName: "Ravi" }],
    });
    expect(h).toContain("This associate is inactive");
    expect(h).toContain("record and its rank history are kept");
    expect(h).not.toContain("Link login");
    expect(h).not.toMatch(/>\s*Deactivate\s*</);
  });
});

describe("static guarantees", () => {
  it("the service writes ONLY through the four database functions (no direct table writes, no service-role client)", () => {
    const s = strip(read("src/server/services/associates.ts"));
    expect(s).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    expect(s).not.toMatch(/createSupabaseAdminClient|service_role/);
    for (const f of [
      "rpc_create_associate",
      "rpc_update_associate",
      "rpc_deactivate_associate",
      "rpc_set_associate_login",
    ])
      expect(s).toContain(f);
  });
  it("routes: view / add / edit / delete map to the associates module; the login link is Super Admin only", () => {
    expect(read("src/app/api/v1/associates/route.ts")).toMatch(
      /module: "associates", action: "view"[\s\S]*module: "associates", action: "add"/,
    );
    expect(read("src/app/api/v1/associates/[id]/route.ts")).toMatch(
      /action: "view"[\s\S]*action: "edit"/,
    );
    expect(read("src/app/api/v1/associates/[id]/deactivate/route.ts")).toContain(
      'module: "associates", action: "delete"',
    );
    expect(read("src/app/api/v1/associates/[id]/login-user/route.ts")).toContain(
      "superAdminOnly: true",
    );
  });
  it("no rank is ever used to decide access, and no business number (percentage / target / incentive) is read or written", () => {
    const all = [
      "src/server/services/associates.ts",
      "src/lib/associates.ts",
      "src/components/features/associates/associate-detail.tsx",
      "src/components/features/associates/associates-view.tsx",
    ]
      .map((f) => strip(read(f)))
      .join("\n");
    expect(all).not.toMatch(
      /direct_pct|leadership_pct|review_period|commission|incentive|sales_target|target_value/i,
    );
    const mig = strip(
      read("supabase/migrations/20270124100000_associates_foundation.sql").replace(/--.*$/gm, ""),
    );
    expect(mig).not.toMatch(/direct_pct|leadership_pct|review_period_months/);
    expect(mig).not.toMatch(/rank_id\s*=.*has_permission|r\.code\s*=\s*'(PA|SPA)'/);
  });
  it("the migration does not replace any existing object and creates no hierarchy / commission table", () => {
    const mig = read("supabase/migrations/20270124100000_associates_foundation.sql").replace(
      /--.*$/gm,
      "",
    );
    expect(mig).not.toMatch(
      /create or replace|drop (function|policy|table|trigger|view)|alter table public\.(?!associate)/i,
    );
    expect(mig).not.toMatch(
      /create table public\.(associate_placements|associate_closure|commission|payout|promotion|incentive|sponsor)/,
    );
  });
  it("design tokens only in the new components", () => {
    for (const f of [
      "associate-detail.tsx",
      "associates-view.tsx",
      "associate-form.tsx",
      "associate-status.tsx",
    ])
      expect(read(`src/components/features/associates/${f}`)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
