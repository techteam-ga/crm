// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isSafeLink } from "@/lib/notifications";
import { LEDGER_ENTRY_LABEL } from "@/lib/payments";
import {
  expenseCreateSchema,
  expenseEditSchema,
  expenseListQuerySchema,
  notificationListQuerySchema,
  outstandingListQuerySchema,
  penaltySettingsSchema,
  reasonSchema,
} from "@/lib/schemas";
import { visibleNav } from "@/lib/nav";
import { buildAccess } from "@/lib/permissions";
import { addExpense, editExpense, listExpenses, voidExpense } from "@/server/services/expenses";
import { listNotifications, markAllNotificationsRead, markNotificationRead } from "@/server/services/notifications";
import { bookingOutstanding, listOutstanding, outstandingTotals } from "@/server/services/outstanding";
import { completeBooking } from "@/server/services/bookings";
import { reversePayment } from "@/server/services/payments";
import { readPenaltySettings, savePenaltySettings } from "@/server/services/penalty-settings";

const U = (n: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

type Call = [table: string, op: string, args: unknown[]];
/** A chainable fake of the supabase client that records query-builder calls and rpc calls. */
function rec(res: Record<string, { data?: unknown; count?: number }> = {}, rpcData: unknown = {}) {
  const calls: Call[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const r = res[table] ?? { data: [], count: 0 };
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) => ok({ data: r.data ?? [], count: r.count ?? 0, error: null });
          if (prop === "maybeSingle")
            return () => Promise.resolve({ data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: null });
          return (...a: unknown[]) => {
            calls.push([table, prop, a]);
            return self;
          };
        },
      },
    );
    return self;
  };
  const rpc = (fn: string, args: Record<string, unknown> = {}) => {
    rpcs.push({ fn, args });
    return Promise.resolve({ data: rpcData, error: null });
  };
  const on = (table: string, op: string, col?: string) =>
    calls.some(([t, o, a]) => t === table && o === op && (col === undefined || a[0] === col));
  return { db: { from, rpc } as never, calls, rpcs, on };
}

describe("G5 expense schemas", () => {
  const base = { projectId: U(1), expenseHeadId: U(2), amount: 100, idempotencyKey: U(3) };
  it("create accepts an optional date + description and rejects a malformed date / overlong description", () => {
    expect(expenseCreateSchema.safeParse({ ...base, expenseDate: "2026-10-05", description: "Survey" }).success).toBe(true);
    expect(expenseCreateSchema.safeParse({ ...base, expenseDate: "05-10-2026" }).success).toBe(false);
    expect(expenseCreateSchema.safeParse({ ...base, description: "x".repeat(501) }).success).toBe(false);
    expect(expenseCreateSchema.parse({ ...base, description: "  trimmed  " }).description).toBe("trimmed");
  });
  it("edit needs head, amount (max 2 decimals) and date; the project cannot be sent", () => {
    const ok = { expenseHeadId: U(2), amount: 12.5, expenseDate: "2026-10-05" };
    expect(expenseEditSchema.safeParse(ok).success).toBe(true);
    expect(expenseEditSchema.safeParse({ ...ok, amount: 1.234 }).success).toBe(false);
    expect(expenseEditSchema.safeParse({ ...ok, expenseDate: undefined }).success).toBe(false);
    expect(Object.keys(expenseEditSchema.shape).sort()).toEqual(["amount", "description", "expenseDate", "expenseHeadId"]);
  });
  it("void / reverse need a reason of 3 to 500 characters", () => {
    expect(reasonSchema.safeParse({ reason: "ab" }).success).toBe(false);
    expect(reasonSchema.safeParse({ reason: "   " }).success).toBe(false);
    expect(reasonSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(reasonSchema.parse({ reason: "  duplicate  " })).toEqual({ reason: "duplicate" });
  });
  it("the list takes a status filter", () => {
    expect(expenseListQuerySchema.parse({ status: "voided" }).status).toBe("voided");
    expect(expenseListQuerySchema.safeParse({ status: "gone" }).success).toBe(false);
  });
});

describe("G5 expense service", () => {
  it("lists by the effective date and the status IN SQL", async () => {
    const r = rec();
    await listExpenses(r.db, { page: 1, from: "2026-10-01", to: "2026-10-31", status: "voided" });
    expect(r.on("project_expenses", "gte", "effective_date")).toBe(true);
    expect(r.on("project_expenses", "lte", "effective_date")).toBe(true);
    expect(r.on("project_expenses", "eq", "status")).toBe(true);
  });
  it("add / edit / void go through the one database function each, with the reason passed along", async () => {
    const r = rec({}, { id: U(9), replayed: false });
    await addExpense(r.db, { projectId: U(1), expenseHeadId: U(2), amount: 5, idempotencyKey: U(3), expenseDate: "2026-10-01", description: "d" });
    await editExpense(r.db, U(9), { expenseHeadId: U(2), amount: 7, expenseDate: "2026-10-02" });
    await voidExpense(r.db, U(9), "duplicate");
    expect(r.rpcs.map((x) => x.fn)).toEqual(["rpc_add_project_expense", "rpc_edit_project_expense", "rpc_void_project_expense"]);
    expect(r.rpcs[0].args).toMatchObject({ p_expense_date: "2026-10-01", p_description: "d" });
    expect(r.rpcs[2].args).toEqual({ p_id: U(9), p_reason: "duplicate" });
  });
});

describe("G8 reversal / G10 completion services", () => {
  it("reverse and complete call exactly one database function", async () => {
    const r = rec({}, { id: U(1), replayed: false });
    await reversePayment(r.db, U(4), "bounced");
    await completeBooking(r.db, U(5));
    expect(r.rpcs).toEqual([
      { fn: "rpc_reverse_payment", args: { p_payment_id: U(4), p_reason: "bounced" } },
      { fn: "rpc_complete_booking", args: { p_booking_id: U(5) } },
    ]);
  });
  it("the ledger entry labels cover payment, refund, reversal and penalty", () => {
    expect(Object.keys(LEDGER_ENTRY_LABEL).sort()).toEqual(["payment", "payment_reversal", "penalty", "refund"]);
  });
});

describe("G6 outstanding service + schema", () => {
  it("every filter runs in SQL over the view; the default shows only bookings that still owe money", async () => {
    const r = rec();
    await listOutstanding(r.db, { page: 2, project: U(1), q: "asha<script>", from: "2026-10-01", to: "2026-10-31" });
    expect(r.on("booking_outstanding", "eq", "project_id")).toBe(true);
    expect(r.on("booking_outstanding", "ilike", "customer_name")).toBe(true);
    expect(r.on("booking_outstanding", "gte", "next_due_date")).toBe(true);
    expect(r.on("booking_outstanding", "lte", "next_due_date")).toBe(true);
    expect(r.on("booking_outstanding", "gt", "outstanding")).toBe(true);
    expect(r.on("booking_outstanding", "range")).toBe(true);
    const ilike = r.calls.find(([, o]) => o === "ilike");
    expect(String((ilike?.[2] as string[])[1])).not.toContain("<");
  });
  it("state=overdue filters on is_overdue; state=all applies no money filter", async () => {
    const a = rec();
    await listOutstanding(a.db, { page: 1, state: "overdue" });
    expect(a.on("booking_outstanding", "eq", "is_overdue")).toBe(true);
    expect(a.on("booking_outstanding", "gt", "outstanding")).toBe(false);
    const b = rec();
    await listOutstanding(b.db, { page: 1, state: "all" });
    expect(b.on("booking_outstanding", "gt", "outstanding")).toBe(false);
    expect(b.on("booking_outstanding", "eq", "is_overdue")).toBe(false);
  });
  it("totals are summed in integer paise over every matching row and count unknown prices", async () => {
    const r = rec({
      booking_outstanding: {
        data: [
          { booking_id: "1", outstanding: 0.1, is_overdue: true, overdue_amount: 0.2, total_price: 10 },
          { booking_id: "2", outstanding: 0.2, is_overdue: false, overdue_amount: 0, total_price: 10 },
          { booking_id: "3", outstanding: null, is_overdue: false, overdue_amount: 0, total_price: null },
        ],
      },
    });
    expect(await outstandingTotals(r.db, {})).toEqual({
      bookings: 3,
      outstanding: 0.3, // 0.1 + 0.2 would be 0.30000000000000004 as floats
      overdueBookings: 1,
      overdueAmount: 0.2,
      priceNotSet: 1,
      capped: false,
    });
  });
  it("a booking's own money summary maps null price to null outstanding", async () => {
    const r = rec({ booking_outstanding: { data: [{ booking_id: U(1), total_price: null, outstanding: null, total_paid: 5 }] } });
    const o = await bookingOutstanding(r.db, U(1));
    expect(o).toMatchObject({ bookingId: U(1), totalPrice: null, outstanding: null, totalPaid: 5 });
  });
  it("the query schema accepts project / customer / due range / state and rejects junk", () => {
    expect(outstandingListQuerySchema.safeParse({ project: U(1), q: "asha", from: "2026-10-01", state: "overdue" }).success).toBe(true);
    expect(outstandingListQuerySchema.safeParse({ state: "bogus" }).success).toBe(false);
    expect(outstandingListQuerySchema.safeParse({ project: "x" }).success).toBe(false);
    expect(outstandingListQuerySchema.parse({})).toEqual({ page: 1 });
  });
});

describe("G7 penalty settings", () => {
  const ok = { enabled: true, ruleType: "flat" as const, value: 50, graceDays: 3 };
  it("validates the rule, the value, the grace and the enable-needs-a-value rule", () => {
    expect(penaltySettingsSchema.safeParse(ok).success).toBe(true);
    expect(penaltySettingsSchema.safeParse({ ...ok, ruleType: "daily" }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, value: -1 }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, value: 1.234 }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, graceDays: 1.5 }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, graceDays: 400 }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, ruleType: "percent_of_instalment", value: 101 }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, value: 0 }).success).toBe(false);
    expect(penaltySettingsSchema.safeParse({ ...ok, enabled: false, value: 0 }).success).toBe(true);
  });
  it("reads and writes only through the two database functions", async () => {
    const r = rec({}, { enabled: false, ruleType: "flat", value: 0, graceDays: 0, isPlaceholder: true });
    await readPenaltySettings(r.db);
    await savePenaltySettings(r.db, ok);
    expect(r.rpcs.map((x) => x.fn)).toEqual(["rpc_penalty_settings", "rpc_update_penalty_settings"]);
    expect(r.rpcs[1].args).toEqual({ p_enabled: true, p_rule_type: "flat", p_value: 50, p_grace_days: 3 });
  });
});

describe("G11 notifications", () => {
  it("lists only unread when asked and returns the unread count; read calls use the two RPCs", async () => {
    const r = rec({ notifications: { data: [], count: 4 } });
    const out = await listNotifications(r.db, { unread: true, page: 1 });
    expect(r.on("notifications", "is", "read_at")).toBe(true);
    expect(out.unreadCount).toBe(4);
    await markNotificationRead(r.db, U(1));
    await markAllNotificationsRead(r.db);
    expect(r.rpcs.map((x) => x.fn)).toEqual(["rpc_mark_notification_read", "rpc_mark_all_notifications_read"]);
  });
  it("query schema: unread flag becomes a boolean, page defaults to 1", () => {
    expect(notificationListQuerySchema.parse({})).toEqual({ unread: false, archived: false, page: 1 });
    expect(notificationListQuerySchema.parse({ unread: "true", page: "2" })).toEqual({ unread: true, archived: false, page: 2 });
    expect(notificationListQuerySchema.safeParse({ unread: "maybe" }).success).toBe(false);
  });
  it("only in-app paths are followed (no URLs, no protocol-relative links)", () => {
    expect(isSafeLink("/bookings/abc")).toBe(true);
    expect(isSafeLink("/emi/red-approvals")).toBe(true);
    expect(isSafeLink("https://evil.example")).toBe(false);
    expect(isSafeLink("//evil.example")).toBe(false);
    expect(isSafeLink("javascript:alert(1)")).toBe(false);
    expect(isSafeLink(null)).toBe(false);
  });
});

describe("navigation for the new pages (permission-driven, never by role name)", () => {
  const grant = (module: string) => ({ view: true, add: false, edit: false, delete: false, scope: "all" as const });
  const access = (modules: string[]) =>
    buildAccess(false, modules.map((m) => ({ module_key: m, can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" })), []);
  void grant;
  it("Outstanding needs accounts.view; Late Penalty needs settings_penalty; Notifications needs notifications.view", () => {
    const keys = (mods: string[], panel: "admin" | "customer" = "admin") => visibleNav(access(mods), panel).map((n) => n.key);
    expect(keys(["accounts"])).toContain("outstanding");
    expect(keys(["plots"])).not.toContain("outstanding");
    expect(keys(["settings_penalty"])).toContain("penalty");
    expect(keys(["accounts"])).not.toContain("penalty");
    expect(keys(["notifications"])).toContain("notifications");
    expect(keys(["notifications"], "customer")).toContain("notifications");
    expect(keys(["accounts"])).not.toContain("notifications");
  });
});
