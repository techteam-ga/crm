// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { expenseCreateSchema, expenseListQuerySchema, emiListQuerySchema } from "@/lib/schemas";
import { NAV_REGISTRY } from "@/lib/nav";

/** Week 3 / 3F-A1 + 3F-B — pure logic and static guarantees. No database, no network. */
const root = path.resolve(import.meta.dirname, "../..");
const U = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const walk = (dir: string, out: string[] = []) => {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const stripComments = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("expense request schemas", () => {
  const base = { projectId: U, expenseHeadId: U, amount: 1250.5, idempotencyKey: U };
  it("accepts a valid expense", () =>
    expect(expenseCreateSchema.safeParse(base).success).toBe(true));
  it.each([0, -1, 10.123, 1e21, Number.NaN, Infinity, 0.001])("rejects the amount %s", (amount) =>
    expect(expenseCreateSchema.safeParse({ ...base, amount }).success).toBe(false),
  );
  it("requires uuids for project, head and key", () => {
    for (const k of ["projectId", "expenseHeadId", "idempotencyKey"] as const)
      expect(expenseCreateSchema.safeParse({ ...base, [k]: "x" }).success, k).toBe(false);
  });
  it("accepts ONLY the SRS fields: any date / description / reference / status / void input is dropped, never stored", () => {
    expect(Object.keys(expenseCreateSchema.shape).sort()).toEqual([
      "amount",
      "expenseHeadId",
      "idempotencyKey",
      "projectId",
    ]);
    const parsed = expenseCreateSchema.parse({
      ...base,
      date: "2026-10-05",
      description: "x",
      reference: "y",
      status: "approved",
      voided: true,
    });
    expect(Object.keys(parsed).sort()).toEqual([
      "amount",
      "expenseHeadId",
      "idempotencyKey",
      "projectId",
    ]);
  });
  it("the list query accepts only project, head, a recorded-on date range and page", () => {
    expect(expenseListQuerySchema.parse({ project: U, head: U, page: "3" })).toEqual({
      project: U,
      head: U,
      page: 3,
    });
    expect(expenseListQuerySchema.safeParse({ project: "nope" }).success).toBe(false);
    expect(expenseListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(Object.keys(expenseListQuerySchema.shape).sort()).toEqual(["from", "head", "page", "project", "to"]);
  });
});

describe("EMI list query: the operational due-date filter", () => {
  it("accepts optional ISO dates and keeps the existing filters", () => {
    expect(
      emiListQuerySchema.parse({
        dueFrom: "2026-10-01",
        dueTo: "2026-12-31",
        colour: "red",
        page: "2",
      }),
    ).toMatchObject({ dueFrom: "2026-10-01", dueTo: "2026-12-31", colour: "red", page: 2 });
    expect(emiListQuerySchema.parse({})).toEqual({ page: 1 });
  });
  it.each(["2026-13-01", "01/10/2026", "yesterday", "2026-10-1"])("rejects the date %s", (d) =>
    expect(emiListQuerySchema.safeParse({ dueFrom: d }).success).toBe(false),
  );
});

describe("the real EMI page and service wire the due-date filter", () => {
  it("the page reads dueFrom/dueTo, the list service applies them to NOT-fully-paid instalments only, and the API passes the same query", () => {
    expect(read("src/app/(app)/emi/page.tsx")).toMatch(/"dueFrom", "dueTo"/);
    const svc = read("src/server/services/emi.ts");
    expect(svc).toMatch(/gt\("remaining_amount", 0\)/);
    expect(svc).toMatch(/gte\("due_date", f\.dueFrom\)/);
    expect(svc).toMatch(/lte\("due_date", f\.dueTo\)/);
    expect(read("src/app/api/v1/emi/route.ts")).toMatch(/emiListQuerySchema/);
  });
});

describe("only Add + List + View exist for expenses (no edit / delete / void)", () => {
  it("the expenses API exports no PATCH / PUT / DELETE, and there is no edit page", () => {
    for (const f of ["src/app/api/v1/expenses/route.ts", "src/app/api/v1/expenses/[id]/route.ts"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/export const (PATCH|PUT|DELETE)/);
    }
    expect(existsSync(path.join(root, "src/app/(app)/expenses/[id]/edit"))).toBe(false);
    // "export" is the read-only Excel / PDF download of the list (GET only, audited).
    expect(readFileSync(path.join(root, "src/app/api/v1/expenses/export/route.ts"), "utf8")).not.toMatch(
      /export const (POST|PATCH|PUT|DELETE)/,
    );
    expect(readdirSync(path.join(root, "src/app/api/v1/expenses")).sort()).toEqual([
      "[id]",
      "export",
      "route.ts",
    ]);
    expect(readdirSync(path.join(root, "src/app/(app)/expenses")).sort()).toEqual([
      "[id]",
      "new",
      "page.tsx",
    ]);
  });
  it("no expense UI component offers Edit, Delete, Void, Approve or Reverse", () => {
    for (const f of walk(path.join(root, "src/components/features/expenses"))) {
      const text = stripComments(readFileSync(f, "utf8"));
      expect(text, f).not.toMatch(/>\s*(Edit|Delete|Void|Approve|Reverse|Cancel Expense)\b/i);
      expect(text, f).not.toMatch(/method:\s*["'](PATCH|PUT|DELETE)["']/);
    }
  });
  it("registers exactly one nav entry for expenses, gated by the expenses module and the admin panel", () => {
    const e = NAV_REGISTRY.filter((n) => n.key === "expenses");
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({
      module: "expenses",
      href: "/expenses",
      panels: ["admin"],
      group: "Finance",
    });
  });
});

describe("forbidden terminology: the client has not defined Outstanding / balance / billed / pending / penalty", () => {
  const files = [
    ...walk(path.join(root, "src/components/features/expenses")),
    ...walk(path.join(root, "src/app/(app)/expenses")),
    ...walk(path.join(root, "src/app/api/v1/expenses")),
    path.join(root, "src/lib/expenses.ts"),
    path.join(root, "src/server/services/expenses.ts"),
    path.join(root, "src/components/features/emi/emi-view.tsx"),
    path.join(root, "src/components/features/emi/booking-emi.tsx"),
  ];
  it("no code, identifier or visible text in the new/changed 3F files uses those terms (comments may state they are NOT implemented)", () => {
    for (const f of files) {
      const code = stripComments(readFileSync(f, "utf8"));
      expect(code, f).not.toMatch(
        /outstanding|balance_due|balanceDue|billed|pendingAmount|pending_amount|penalt/i,
      );
    }
  });
  it("the EmiAmountsView type exposes only neutral schedule terms", () => {
    const src = read("src/lib/emi.ts");
    const t = src.slice(
      src.indexOf("export type EmiAmountsView"),
      src.indexOf("export type EmiListItem"),
    );
    const fields = [...t.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
    expect(fields).toEqual([
      "bookingId",
      "instalmentCount",
      "scheduledTotal",
      "paidAmount",
      "unpaidAmount",
      "overdueAmount",
      "overdueCount",
      "nextDueDate",
      "isClosed",
    ]);
  });
  it("the migrations define each derived amount in comments and contain no outstanding/penalty code", () => {
    const sql = read("supabase/migrations/20261206100000_emi_amounts.sql");
    for (const term of [
      "scheduled_total",
      "paid_amount",
      "unpaid_amount",
      "overdue_amount",
      "overdue_count",
      "next_due_date",
    ])
      expect(sql).toMatch(new RegExp(`--\\s+${term}`));
    const code = sql
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n");
    expect(code).not.toMatch(/outstanding|balance_due|billed|pending_amount|penalt/i);
  });
});

describe("open client decisions are recorded, not resolved", () => {
  it("the plan and migrations keep CD-2, CD-9 and CD-16a as unresolved, with edit/delete refused at the database", () => {
    const m = read("supabase/migrations/20261129100000_project_expenses.sql");
    expect(m).toMatch(/CD-16a/);
    expect(m).toMatch(/PROVISIONAL/);
    expect(m).toMatch(/cannot be edited or removed yet/);
    expect(read("supabase/migrations/20261206100000_emi_amounts.sql")).toMatch(/CD-2/);
  });
});
