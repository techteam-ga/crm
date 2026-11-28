// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  EMI_COLOURS,
  EMI_COLOUR_LABEL,
  EMI_COLOUR_MEANING,
  INSTALMENT_STATUS_LABEL,
} from "@/lib/emi";
import { buildAccess, hasAction } from "@/lib/permissions";
import {
  emiListQuerySchema,
  emiRedDecisionSchema,
  emiScheduleSchema,
  paymentCreateSchema,
} from "@/lib/schemas";
import { mapDbError } from "@/server/http/errors";
import {
  createSchedule,
  decideRed,
  getSchedule,
  listEmi,
  listRedApprovals,
} from "@/server/services/emi";

const U = (n: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const sched = (instalments: unknown) => ({ bookingId: U(1), customerId: U(2), instalments });
const one = { seq: 1, dueDate: "2027-01-10", amount: 1000.5 };

describe("SRS colour vocabulary (FR-EMI-002) — exact, not reinterpreted", () => {
  it("has exactly Green, Orange, Yellow, Red in that order, with the SRS meanings", () => {
    expect([...EMI_COLOURS]).toEqual(["green", "orange", "yellow", "red"]);
    expect(EMI_COLOUR_LABEL).toEqual({
      green: "Green",
      orange: "Orange",
      yellow: "Yellow",
      red: "Red",
    });
    expect(EMI_COLOUR_MEANING.orange).toBe("1st EMI missed");
    expect(EMI_COLOUR_MEANING.yellow).toBe("2nd EMI missed");
    expect(EMI_COLOUR_MEANING.red).toBe("3 consecutive EMIs missed");
  });
  it("instalment statuses use the Table 26 vocabulary (Paid / Partial / Pending / Missed)", () => {
    expect(INSTALMENT_STATUS_LABEL).toEqual({
      pending: "Pending",
      partial: "Partial",
      paid: "Paid",
      overdue: "Missed",
      closed: "Closed", // 3D-C: booking cancelled, instalment not fully paid
    });
  });
});

describe("explicit schedule input (server-side zod)", () => {
  it("accepts instalments exactly as supplied", () => {
    expect(
      emiScheduleSchema.safeParse(sched([one, { seq: 2, dueDate: "2027-02-10", amount: 1 }]))
        .success,
    ).toBe(true);
  });
  it("rejects empty, over 360, bad dates, non-integer seq, and non-money amounts", () => {
    expect(emiScheduleSchema.safeParse(sched([])).success).toBe(false);
    expect(
      emiScheduleSchema.safeParse(
        sched(Array.from({ length: 361 }, (_, i) => ({ ...one, seq: Math.min(i + 1, 360) }))),
      ).success,
    ).toBe(false);
    for (const bad of [
      { ...one, dueDate: "10/01/2027" },
      { ...one, seq: 1.5 },
      { ...one, seq: 0 },
      { ...one, amount: 0 },
      { ...one, amount: -1 },
      { ...one, amount: 1.005 },
      { ...one, amount: "100" },
      { ...one, amount: 1e21 },
      { seq: 1, dueDate: "2027-01-10" },
    ])
      expect(emiScheduleSchema.safeParse(sched([bad])).success, JSON.stringify(bad)).toBe(false);
  });
  it("carries NO generator inputs and cannot smuggle derived fields (count, first date, interest, price, colour)", () => {
    const r = emiScheduleSchema.parse({
      ...sched([one]),
      count: 12,
      firstDueDate: "2027-01-01",
      interest: 9,
      price: 1e6,
      colour: "green",
      status: "paid",
    });
    expect(Object.keys(r).sort()).toEqual(["bookingId", "customerId", "instalments"]);
    expect(Object.keys(r.instalments[0]).sort()).toEqual(["amount", "dueDate", "seq"]);
  });
  it("Red decisions need a remark of 1–500 characters (both outcomes)", () => {
    expect(emiRedDecisionSchema.safeParse({ remark: "  ok " }).data).toEqual({ remark: "ok" });
    for (const r of ["", "   ", "x".repeat(501), undefined])
      expect(emiRedDecisionSchema.safeParse({ remark: r }).success).toBe(false);
  });
  it("list query accepts the SRS colours and the 'review' (needs a rule) bucket only", () => {
    for (const c of ["green", "orange", "yellow", "red", "review"])
      expect(emiListQuerySchema.safeParse({ colour: c }).success, c).toBe(true);
    expect(emiListQuerySchema.safeParse({ colour: "blue" }).success).toBe(false);
    expect(emiListQuerySchema.parse({})).toEqual({ page: 1 });
  });
  it("a payment request may carry an optional explicit instalment id — a UUID or null, never inferred", () => {
    const base = {
      bookingId: U(1),
      customerId: U(2),
      amount: 10,
      paymentTypeId: U(3),
      paymentModeId: U(4),
      paymentDate: "2026-10-05",
      idempotencyKey: U(5),
    };
    expect(paymentCreateSchema.safeParse(base).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...base, instalmentId: U(6) }).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...base, instalmentId: null }).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...base, instalmentId: "x" }).success).toBe(false);
  });
});

describe("error mapping for EMI functions", () => {
  it("maps database refusals to safe HTTP statuses", () => {
    expect(
      mapDbError({ message: "SIGNATURE_FORBIDDEN: not allowed to create EMI schedules" })?.status,
    ).toBe(403);
    expect(
      mapDbError({
        message:
          "SIGNATURE_CONFLICT: this booking already has an EMI schedule and amendments are not defined",
      })?.status,
    ).toBe(409);
    expect(
      mapDbError({
        message: "SIGNATURE_INVALID: the payment exceeds the amount still due on this instalment",
      })?.status,
    ).toBe(422);
    expect(
      mapDbError({ message: "SIGNATURE_NOT_FOUND: instalment not found for this booking" })?.status,
    ).toBe(404);
  });
});

function fakeDb(tables: Record<string, { data?: unknown; error?: { message: string } | null }>) {
  const calls: [string, string, unknown[]][] = [];
  const from = (table: string) => {
    const res = tables[table] ?? { data: [], error: null };
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) =>
              ok({
                data: res.data ?? null,
                error: res.error ?? null,
                count: Array.isArray(res.data) ? res.data.length : 0,
              });
          if (prop === "maybeSingle")
            return () =>
              Promise.resolve({
                data: Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null),
                error: res.error ?? null,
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
  return {
    db: {
      from,
      rpc: vi.fn(async (name: string, args: unknown) => {
        calls.push(["rpc", name, [args]]);
        return {
          data: tables[`rpc:${name}`]?.data ?? null,
          error: tables[`rpc:${name}`]?.error ?? null,
        };
      }),
    } as never,
    calls,
  };
}

describe("EMI service", () => {
  it("createSchedule calls ONLY the database function with the supplied list (no table writes)", async () => {
    const { db, calls } = fakeDb({
      "rpc:rpc_create_emi_schedule": { data: { count: 1, replayed: false } },
    });
    expect(
      await createSchedule(db, { bookingId: U(1), customerId: U(2), instalments: [one] }),
    ).toEqual({ count: 1, replayed: false });
    expect(calls).toEqual([
      [
        "rpc",
        "rpc_create_emi_schedule",
        [{ p_booking_id: U(1), p_customer_id: U(2), p_instalments: [one] }],
      ],
    ]);
  });
  it("decideRed calls only rpc_decide_emi_red and reports replays", async () => {
    const { db, calls } = fakeDb({
      "rpc:rpc_decide_emi_red": { data: { id: U(3), decision: "approved", replayed: true } },
    });
    expect(await decideRed(db, U(3), "approved", "ok")).toEqual({
      id: U(3),
      decision: "approved",
      replayed: true,
    });
    expect(calls[0]).toEqual([
      "rpc",
      "rpc_decide_emi_red",
      [{ p_request_id: U(3), p_decision: "approved", p_remark: "ok" }],
    ]);
  });
  it("propagates a database refusal unchanged", async () => {
    const { db } = fakeDb({
      "rpc:rpc_decide_emi_red": {
        error: { message: "SIGNATURE_CONFLICT: this request was already decided (approved)" },
      },
    });
    await expect(decideRed(db, U(3), "rejected", "x")).rejects.toMatchObject({
      message: expect.stringContaining("already decided"),
    });
  });
  it("getSchedule maps derived instalment facts and health (colour may be null = needs a rule)", async () => {
    const { db } = fakeDb({
      emi_instalment_state: {
        data: [
          {
            id: U(7),
            booking_id: U(1),
            customer_id: U(2),
            seq: 1,
            due_date: "2026-09-10",
            amount: 100,
            paid_amount: 40,
            remaining_amount: 60,
            status: "overdue",
            is_missed: true,
            paid_on_time: null,
          },
        ],
      },
      booking_emi_health: {
        data: [
          {
            booking_id: U(1),
            customer_id: U(2),
            instalment_count: 3,
            missed_total: 2,
            missed_run: 1,
            colour: null,
          },
        ],
      },
    });
    const r = await getSchedule(db, U(1));
    expect(r.instalments[0]).toMatchObject({
      seq: 1,
      paidAmount: 40,
      remainingAmount: 60,
      status: "overdue",
      isMissed: true,
    });
    expect(r.health).toMatchObject({ colour: null, missedTotal: 2, missedRun: 1 });
  });
  it("listEmi filters and pages IN SQL over booking_emi_list (project / customer / colour), maps context + amounts, and never writes", async () => {
    const rows = [
      {
        booking_id: U(3),
        customer_id: U(4),
        instalment_count: 3,
        missed_total: 3,
        missed_run: 3,
        colour: "red",
        scheduled_total: 300,
        paid_amount: 0,
        unpaid_amount: 300,
        overdue_amount: 300,
        overdue_count: 3,
        next_due_date: null,
        is_closed: false,
        customer_name: "Neha",
        plot_no: "B-1",
        project_name: "Green",
      },
    ];
    const { db, calls } = fakeDb({ booking_emi_list: { data: rows } });
    const r = await listEmi(db, { page: 1, q: "neh", project: U(9), colour: "red" });
    expect(r.items[0]).toMatchObject({
      colour: "red",
      customerName: "Neha",
      projectName: "Green",
      plotNo: "B-1",
      amounts: { overdueAmount: 300, scheduledTotal: 300 },
    });
    expect(r.total).toBe(1);
    const on = (op: string, col: string) =>
      calls.some(([t, o, a]) => t === "booking_emi_list" && o === op && a[0] === col);
    expect(on("eq", "colour")).toBe(true);
    expect(on("eq", "project_id")).toBe(true);
    expect(on("ilike", "customer_name")).toBe(true);
    expect(calls.some(([, o]) => o === "range")).toBe(true); // paging happens in the database
    expect(calls.filter(([, op]) => ["insert", "update", "delete", "upsert"].includes(op))).toEqual([]);
    const withReview = fakeDb({ booking_emi_list: { data: [] } });
    await listEmi(withReview.db, { page: 1, colour: "review" });
    expect(
      withReview.calls.some(
        ([t, op, a]) => t === "booking_emi_list" && op === "is" && a[0] === "colour",
      ),
    ).toBe(true);
  });
  it("listRedApprovals filters by customer / project / date and pages", async () => {
    const { db, calls } = fakeDb({ emi_red_approvals: { data: [] } });
    const r = await listRedApprovals(db, { q: "asha", project: U(9), from: "2026-10-01", to: "2026-10-31", page: 2 });
    expect(r).toMatchObject({ items: [], page: 2, pageSize: 25 });
    const sel = calls.find(([t, o]) => t === "emi_red_approvals" && o === "select");
    expect(String(sel?.[2][0])).toContain("customers!inner(name)");
    expect(String(sel?.[2][0])).toContain("plots!inner");
    for (const op of ["ilike", "gte", "lte", "range"])
      expect(calls.some(([t, o]) => t === "emi_red_approvals" && o === op)).toBe(true);
  });
  it("listRedApprovals maps requests and decisions", async () => {
    const { db } = fakeDb({
      emi_red_approvals: {
        data: [
          {
            id: U(5),
            booking_id: U(1),
            customer_id: U(2),
            requested_at: "2026-10-05T00:00:00Z",
            requested_for_date: "2026-10-05",
            decision: "pending",
            decided_at: null,
            remark: null,
            customers: { name: "Asha" },
            bookings: { plots: { plot_no: "A-1", projects: { name: "Eco" } } },
          },
        ],
      },
    });
    expect((await listRedApprovals(db)).items[0]).toMatchObject({
      decision: "pending",
      customerName: "Asha",
      plotNo: "A-1",
      projectName: "Eco",
    });
  });
});

describe("special action gate used by the approve / reject routes", () => {
  it("only a holder of emi_red.approve (or the Super Admin) passes; 'emi' CRUD grants alone do not", () => {
    const crud = buildAccess(
      false,
      [
        {
          module_key: "emi",
          can_view: true,
          can_add: true,
          can_edit: true,
          can_delete: true,
          data_scope: "all",
        },
      ],
      [],
    );
    expect(hasAction(crud, "emi_red.approve")).toBe(false);
    expect(hasAction(buildAccess(false, [], ["emi_red.approve"]), "emi_red.approve")).toBe(true);
    expect(hasAction(buildAccess(true, [], []), "emi_red.approve")).toBe(true);
  });
});
