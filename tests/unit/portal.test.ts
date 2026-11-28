// @vitest-environment node
import { describe, expect, it } from "vitest";
import { visibleNav } from "@/lib/nav";
import { buildAccess } from "@/lib/permissions";
import {
  ownCheckoutSchema,
  ownOrderSchema,
  pickNextDue,
  portalPageSchema,
  worstColour,
} from "@/lib/portal";
import { AppError } from "@/server/http/errors";
import { myBookings, myCustomer, myEmi, myReceipts } from "@/server/services/portal";

const U = (n: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

type Call = [table: string, op: string, args: unknown[]];
/** Chainable fake of the supabase query builder: records every call, resolves with `res[table]`. */
function rec(res: Record<string, { data?: unknown; count?: number }> = {}) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const r = res[table] ?? { data: [], count: 0 };
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) =>
              ok({ data: r.data ?? [], count: r.count ?? 0, error: null });
          if (prop === "maybeSingle")
            return () =>
              Promise.resolve({
                data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data,
                error: null,
              });
          return (...a: unknown[]) => {
            calls.push([table, prop, a]);
            return self;
          };
        },
      },
    );
    return self;
  };
  const eq = (table: string, col: string) =>
    calls.find(([t, o, a]) => t === table && o === "eq" && a[0] === col)?.[2][1];
  return { db: { from } as never, calls, eq };
}

const grant = (module: string, scope = "own") => ({
  module_key: module,
  can_view: true,
  can_add: module === "online_payments",
  can_edit: false,
  can_delete: false,
  data_scope: scope,
});

describe("customer is derived from the login link, never from the request (IDOR)", () => {
  it("myCustomer looks the customer up by customers.user_id = the signed-in user", async () => {
    const r = rec({ customers: { data: [{ id: U(1), name: "Asha" }] } });
    expect(await myCustomer(r.db, U(9))).toEqual({ id: U(1), name: "Asha" });
    expect(r.eq("customers", "user_id")).toBe(U(9));
  });
  it("a login with no linked customer record gets 404, not someone else's data", async () => {
    const r = rec({ customers: { data: [] } });
    await expect(myCustomer(r.db, U(9))).rejects.toMatchObject({ status: 404 });
    await expect(myCustomer(r.db, U(9))).rejects.toBeInstanceOf(AppError);
  });
  it("every portal read is filtered by the derived customer id (on top of RLS)", async () => {
    const r = rec();
    await myBookings(r.db, U(1));
    expect(r.eq("bookings", "customer_id")).toBe(U(1));
    const e = rec();
    await myEmi(e.db, U(1));
    expect(e.eq("emi_instalment_state", "customer_id")).toBe(U(1));
    expect(e.eq("booking_emi_health", "customer_id")).toBe(U(1));
    expect(e.eq("bookings", "customer_id")).toBe(U(1));
    const rc = rec();
    const out = await myReceipts(rc.db, U(1), 2);
    expect(rc.eq("receipts", "customer_id")).toBe(U(1));
    expect(out.page).toBe(2);
    const range = rc.calls.find(([t, o]) => t === "receipts" && o === "range");
    expect(range?.[2]).toEqual([25, 49]);
  });
  it("the selling associate is never exposed to the customer", async () => {
    const r = rec({
      bookings: {
        data: [
          {
            id: U(5), status: "booked", plot_id: U(6), customer_id: U(1), rate: 1, discount: 0, payment_plan: "emi",
            reserved_at: "2026-01-01T00:00:00Z", reserved_until: "2026-01-08T00:00:00Z", booked_at: "2026-01-02T00:00:00Z",
            released_at: null, cancelled_at: null, plots: { plot_no: "A1", status: "booked", project_id: U(7), projects: { name: "P" } },
            customers: { name: "Asha" }, associate_id: U(8),
          },
        ],
      },
    });
    const [b] = await myBookings(r.db, U(1));
    expect(b.associateId).toBeNull();
    expect(b.associateName).toBeNull();
    expect(b.associateCode).toBeNull();
  });
});

describe("request schemas", () => {
  it("Pay Now takes no customer id and validates money like the staff flow", () => {
    const ok = { bookingId: U(1), amount: 100.5, paymentTypeId: U(2), paymentModeId: U(3), idempotencyKey: U(4) };
    expect(ownOrderSchema.safeParse(ok).success).toBe(true);
    expect(ownOrderSchema.parse({ ...ok, customerId: U(9) })).not.toHaveProperty("customerId");
    expect(ownOrderSchema.safeParse({ ...ok, amount: 0 }).success).toBe(false);
    expect(ownOrderSchema.safeParse({ ...ok, amount: 1.234 }).success).toBe(false);
    expect(ownOrderSchema.safeParse({ ...ok, bookingId: "x" }).success).toBe(false);
  });
  it("checkout driver accepts only the three fake scenarios and a safe order id", () => {
    expect(ownCheckoutSchema.safeParse({ orderId: "order_fake_1", scenario: "pay" }).success).toBe(true);
    expect(ownCheckoutSchema.safeParse({ orderId: "a b", scenario: "pay" }).success).toBe(false);
    expect(ownCheckoutSchema.safeParse({ orderId: "o1", scenario: "refund" }).success).toBe(false);
  });
  it("page defaults to 1 and rejects nonsense", () => {
    expect(portalPageSchema.parse({})).toEqual({ page: 1 });
    expect(portalPageSchema.safeParse({ page: "0" }).success).toBe(false);
  });
});

describe("dashboard widgets (pure)", () => {
  it("worstColour ranks red > yellow > orange > green and reports 'needs a rule' separately", () => {
    expect(worstColour(["green", "orange"])).toEqual({ colour: "orange", needsRule: false });
    expect(worstColour(["green", "red", "yellow"])).toEqual({ colour: "red", needsRule: false });
    expect(worstColour([null, "green"])).toEqual({ colour: "green", needsRule: true });
    expect(worstColour([null])).toEqual({ colour: null, needsRule: true });
    expect(worstColour([])).toEqual({ colour: null, needsRule: false });
  });
  const row = (id: string, seq: number, due: string, remaining: number, closed = false) => ({
    id, bookingId: "b", customerId: "c", seq, dueDate: due, amount: 100, paidAmount: 100 - remaining, remainingAmount: remaining,
    status: "pending" as const, isMissed: false, paidOnTime: null, isClosed: closed, projectName: "P", plotNo: "A1",
  });
  it("pickNextDue is the earliest unpaid, non-cancelled instalment and flags overdue", () => {
    const r = pickNextDue(
      [row("i3", 3, "2026-12-05", 100), row("i1", 1, "2026-10-05", 0), row("i2", 2, "2026-11-05", 40), row("x", 9, "2026-01-01", 50, true)],
      "2026-11-10",
    );
    expect(r).toMatchObject({ instalmentId: "i2", remainingAmount: 40, overdue: true });
    expect(pickNextDue([row("a", 1, "2026-10-05", 0)], "2026-11-10")).toBeNull();
    expect(pickNextDue([row("a", 1, "2026-12-05", 10)], "2026-11-10")?.overdue).toBe(false);
  });
});

describe("customer / advisor menus (BRD 8.2) are permission-driven and panel-scoped", () => {
  const keys = (a: ReturnType<typeof buildAccess>, panel: "admin" | "advisor" | "customer" | "investor") =>
    visibleNav(a, panel).map((n) => n.key);
  const customer = buildAccess(
    false,
    [grant("bookings"), grant("customers"), grant("accounts"), grant("emi"), grant("online_payments")],
    [],
  );
  it("Customer: Dashboard, My Bookings, My EMI Status, My Receipts, Pay Online (BRD Table 12)", () => {
    expect(visibleNav(customer, "customer").map((n) => n.label)).toEqual([
      "Dashboard",
      "My Bookings",
      "My EMI Status",
      "My Receipts",
      "Pay Online",
    ]);
  });
  it("without the online_payments grant there is no Pay Online; without emi no EMI page", () => {
    const noPay = buildAccess(false, [grant("bookings"), grant("accounts"), grant("emi")], []);
    expect(keys(noPay, "customer")).not.toContain("my_pay");
    const noEmi = buildAccess(false, [grant("bookings"), grant("accounts")], []);
    expect(keys(noEmi, "customer")).not.toContain("my_emi");
  });
  it("Advisor with accounts + emi view gets My Payments / My Receipts / My EMI, not the staff finance menus", () => {
    const advisor = buildAccess(false, [grant("bookings"), grant("accounts"), grant("emi")], []);
    const k = keys(advisor, "advisor");
    expect(k).toEqual(expect.arrayContaining(["my_payments", "my_receipts", "my_emi"]));
    expect(k).not.toContain("bookings"); // the Bookings tab is hidden (UAT)
    expect(k).not.toContain("payments");
    expect(k).not.toContain("receipts");
    expect(k).not.toContain("emi");
    expect(k).not.toContain("my_pay");
    expect(k).not.toContain("my_bookings");
  });
  it("Investor keeps no finance menu even if (wrongly) granted view; the admin panel never shows /my/*", () => {
    const sneaky = buildAccess(false, [grant("accounts"), grant("emi"), grant("online_payments")], []);
    expect(keys(sneaky, "investor").filter((x) => x.startsWith("my_"))).toEqual([]);
    expect(keys(sneaky, "admin").filter((x) => x.startsWith("my_"))).toEqual([]);
  });
});
