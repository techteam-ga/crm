// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { withRole } from "./helpers";
import { cancelWorld, day, type World } from "./cancel-support";

/**
 * Week 3 / 3D-B — open / calculate / hold / approve / withdraw (frozen spec v2). Super Admin ONLY. Nothing here cancels a booking or releases a plot.
 * GST: the final deduction is typed (provisional, Q5). on_hold -> withdraw ONLY. No refund payment exists (3D-D blocked on Q2).
 */
let w: World;
beforeEach(async () => {
  w = await cancelWorld();
});
afterEach(async () => {
  await w.db.close();
});
const booked = async (paid = 0) => {
  const b = await w.booking("booked");
  if (paid) await w.pay(b.id, paid);
  return b;
};

describe("opening a case: eligibility and who may", () => {
  it("opens for a RESERVED booking (nothing paid): refund 0.00, awaiting_approval, booking and plot untouched", async () => {
    const r = await w.booking("reserved");
    const c = await w.openAsSA({ booking: r.id });
    expect(c).toMatchObject({ state: "awaiting_approval", replayed: false });
    expect(await w.caseRow(c.id)).toMatchObject({ r: "0.00", s: null, p: "0.00", t: "0.00" });
    expect(
      await w.one(
        "select booking_status_at_open b, paid_count c from cancellation_cases where id = $1",
        [c.id],
      ),
    ).toEqual({ b: "reserved", c: 0 });
    expect(await w.bookingState(r.id)).toMatchObject({ bs: "reserved", ps: "reserved" });
  });
  it("opens for a BOOKED booking: the refund is calculated from the posted payments", async () => {
    const b = await booked(500);
    const c = await w.openAsSA({ booking: b.id, commission: 50, commissionReason: "earned" });
    expect(await w.caseRow(c.id)).toMatchObject({
      state: "awaiting_approval",
      r: "450.00",
      p: "500.00",
      t: "50.00",
    });
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked" });
  });
  it("refuses an ineligible booking: a RELEASED booking, an unknown booking, and (after Cancel & Release) a CANCELLED one", async () => {
    await w.db.query(
      "update settings set value = '0.0001'::jsonb where key = 'bookings.reservation_hold_hours'",
    );
    const r = await w.booking("reserved");
    await new Promise((x) => setTimeout(x, 700));
    await w.asRole("Sales Admin", (q) => q("select public.rpc_release_reservation($1)", [r.id]), {
      commit: true,
    });
    expect((await w.bookingState(r.id)).bs).toBe("released");
    await expect(w.openAsSA({ booking: r.id })).rejects.toThrow(
      /only a reserved or booked booking can be cancelled; this one is released/,
    );
    await expect(w.openAsSA({ booking: randomUUID() })).rejects.toThrow(/booking not found/);
    await w.db.query(
      "update settings set value = '48'::jsonb where key = 'bookings.reservation_hold_hours'",
    );
    const b = await booked();
    const c = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.approve(q, c.id));
    await w.asSA((q) => w.execute(q, c.id));
    await expect(w.openAsSA({ booking: b.id })).rejects.toThrow(
      /only a reserved or booked booking can be cancelled; this one is cancelled/,
    );
  });
  it("only the SUPER ADMIN can open, approve, withdraw (every other role refused; nothing written)", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    for (const role of [
      "Management",
      "Accounts",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ]) {
      await expect(
        w.asRole(role, (q) => w.open(q, { booking: b.id, key: randomUUID() })),
        role,
      ).rejects.toThrow(/only the Super Admin can open a cancellation/);
      await expect(
        w.asRole(role, (q) => w.approve(q, c.id)),
        role,
      ).rejects.toThrow(/only the Super Admin can approve/);
      await expect(
        w.asRole(role, (q) => w.withdraw(q, c.id)),
        role,
      ).rejects.toThrow(/only the Super Admin can withdraw/);
    }
    expect(await w.count("cancellation_cases")).toBe(1);
    expect((await w.caseRow(c.id)).state).toBe("awaiting_approval");
  });
  it("authority is NOT grantable: giving Accounts every module permission and every special action still does not let it cancel", async () => {
    const b = await booked(100);
    const acc = (await w.one("select id from roles where name = 'Accounts'")).id as string;
    await w.db.query(
      "insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope) select $1, key, true, true, true, true, 'all' from permission_modules on conflict (role_id, module_key) do update set can_view = true, can_add = true, can_edit = true, can_delete = true, data_scope = 'all'",
      [acc],
    );
    await w.db.query(
      "insert into role_action_grants (role_id, action_key) select $1, key from permission_actions on conflict do nothing",
      [acc],
    );
    await expect(w.asRole("Accounts", (q) => w.open(q, { booking: b.id }))).rejects.toThrow(
      /only the Super Admin/,
    );
  });
  it("anon cannot execute any cancellation function", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    const calls: [string, unknown[]][] = [
      [
        "select public.rpc_open_cancellation_case($1,'x',0,null,false,null,null,null,'[]'::jsonb,'[]'::jsonb,null,$2)",
        [b.id, randomUUID()],
      ],
      ["select public.rpc_approve_cancellation_case($1)", [c.id]],
      ["select public.rpc_withdraw_cancellation_case($1,'x')", [c.id]],
      ["select public.rpc_cancel_and_release($1)", [c.id]],
    ];
    for (const [sql, params] of calls)
      await expect(
        withRole(w.db, "anon", null, (q) => q(sql, params)),
        sql,
      ).rejects.toThrow(/permission denied/);
  });
});

describe("deductions: validation and snapshot", () => {
  it("commission: amount >= 0 exact; a reason is MANDATORY whenever the amount is above zero; zero needs none", async () => {
    const b = await booked(1000);
    await expect(
      w.openAsSA({ booking: b.id, commission: 10, commissionReason: null }),
    ).rejects.toThrow(/reason is required for the commission deduction/);
    await expect(
      w.openAsSA({ booking: b.id, commission: 10, commissionReason: "   " }),
    ).rejects.toThrow(/reason is required for the commission deduction/);
    for (const bad of [-1, "10.005", "1000000000000.00"])
      await expect(
        w.openAsSA({ booking: b.id, commission: bad, commissionReason: "x" }),
        String(bad),
      ).rejects.toThrow(/commission deduction/);
    const ok = await w.openAsSA({ booking: b.id, commission: 0 });
    expect(
      await w.one(
        "select commission_amount::text a, commission_reason r from cancellation_cases where id = $1",
        [ok.id],
      ),
    ).toEqual({ a: "0.00", r: null });
  });
  it("commission is stored exactly with its reason (manual; nothing is looked up)", async () => {
    const b = await booked(1000);
    const c = await w.openAsSA({
      booking: b.id,
      commission: "125.35",
      commissionReason: "Commission earned on the sale",
    });
    expect(
      await w.one(
        "select commission_amount::text a, commission_reason r from cancellation_cases where id = $1",
        [c.id],
      ),
    ).toEqual({ a: "125.35", r: "Commission earned on the sale" });
  });
  it("GST snapshot: applicable with a typed FINAL amount; rate and base are optional notes; nothing is calculated and no rate is assumed", async () => {
    const b = await booked(1000);
    const c = await w.openAsSA({
      booking: b.id,
      gstApplicable: true,
      gstRate: "18",
      gstBase: "100.00",
      gstAmount: "17.50",
    }); // 17.50 != 18% of 100: stored as typed
    expect(
      await w.one(
        "select gst_applicable a, gst_rate::text r, gst_base_amount::text b, gst_amount::text g, total_deductions::text t, refund_amount::text f from cancellation_cases where id = $1",
        [c.id],
      ),
    ).toEqual({ a: true, r: "18.0000", b: "100.00", g: "17.50", t: "17.50", f: "982.50" });
    await w.asSA((q) => w.withdraw(q, c.id));
    const n = await w.openAsSA({ booking: b.id, gstApplicable: true, gstAmount: 0 });
    expect(
      await w.one(
        "select gst_rate r, gst_base_amount b, gst_amount::text g from cancellation_cases where id = $1",
        [n.id],
      ),
    ).toEqual({ r: null, b: null, g: "0.00" });
  });
  it("GST validation: not applicable => amount 0 and no rate / base; applicable => a non-negative typed amount; rate 0..100 with <= 4 decimals; base >= 0", async () => {
    const b = await booked(1000);
    await expect(w.openAsSA({ booking: b.id, gstApplicable: false, gstAmount: 5 })).rejects.toThrow(
      /marked as not applicable/,
    );
    await expect(w.openAsSA({ booking: b.id, gstApplicable: false, gstRate: 18 })).rejects.toThrow(
      /marked as not applicable/,
    );
    await expect(w.openAsSA({ booking: b.id, gstApplicable: false, gstBase: 100 })).rejects.toThrow(
      /marked as not applicable/,
    );
    await expect(
      w.openAsSA({ booking: b.id, gstApplicable: true, gstAmount: null }),
    ).rejects.toThrow(/GST deduction is required/);
    await expect(w.openAsSA({ booking: b.id, gstApplicable: true, gstAmount: -1 })).rejects.toThrow(
      /cannot be negative/,
    );
    await expect(
      w.openAsSA({ booking: b.id, gstApplicable: true, gstAmount: "1.005" }),
    ).rejects.toThrow(/at most 2 decimal/);
    for (const rate of [-1, 100.5, "18.12345"])
      await expect(
        w.openAsSA({ booking: b.id, gstApplicable: true, gstAmount: 1, gstRate: rate }),
        String(rate),
      ).rejects.toThrow(/GST rate must be between 0 and 100/);
    await expect(
      w.openAsSA({ booking: b.id, gstApplicable: true, gstAmount: 1, gstBase: -5 }),
    ).rejects.toThrow(/cannot be negative/);
    expect(await w.count("cancellation_cases")).toBe(0);
  });
  it("MULTIPLE government fees are stored one by one (amount, description, nullable reference), never as one aggregate", async () => {
    const b = await booked(1000);
    const c = await w.openAsSA({
      booking: b.id,
      fees: [
        { amount: "300.25", description: "Registration fee", reference: "REC-1" },
        { amount: "12.10", description: "Stamp charge" },
        { amount: 5, description: "Handling", reference: "   " },
      ],
    });
    const rows = await w.all(
      "select amount::text a, description d, reference r from cancellation_government_fees where case_id = $1 order by amount desc",
      [c.id],
    );
    expect(rows).toEqual([
      { a: "300.25", d: "Registration fee", r: "REC-1" },
      { a: "12.10", d: "Stamp charge", r: null },
      { a: "5.00", d: "Handling", r: null },
    ]);
    expect((await w.caseRow(c.id)).t).toBe("317.35");
  });
  it("every government fee needs a description and a positive exact amount; unknown fields are rejected; reference is optional", async () => {
    const b = await booked(1000);
    const bad: [unknown, RegExp][] = [
      [[{ amount: 5 }], /needs a description/],
      [[{ amount: 5, description: "  " }], /needs a description/],
      [[{ amount: 0, description: "x" }], /greater than zero/],
      [[{ amount: -3, description: "x" }], /greater than zero/],
      [[{ amount: "1.234", description: "x" }], /at most 2 decimal/],
      [[{ description: "x" }], /amount is missing or is not a number/],
      [[{ amount: "abc", description: "x" }], /not a valid number/],
      [[{ amount: 5, description: "x", note: "y" }], /unexpected fields/],
      [{ amount: 5 }, /must be a list/],
    ];
    for (const [fees, re] of bad)
      await expect(w.openAsSA({ booking: b.id, fees }), JSON.stringify(fees)).rejects.toThrow(re);
    await expect(
      w.openAsSA({
        booking: b.id,
        fees: Array.from({ length: 51 }, () => ({ amount: 1, description: "x" })),
      }),
    ).rejects.toThrow(/too many government fees/);
    expect(await w.count("cancellation_cases")).toBe(0);
  });
  it("MULTIPLE other deductions: each needs an amount and a reason; no categories are invented", async () => {
    const b = await booked(1000);
    const c = await w.openAsSA({
      booking: b.id,
      others: [
        { amount: "20.20", reason: "Administrative cost" },
        { amount: 1, reason: "Courier" },
      ],
    });
    expect(
      await w.all(
        "select amount::text a, reason r from cancellation_other_deductions where case_id = $1 order by amount desc",
        [c.id],
      ),
    ).toEqual([
      { a: "20.20", r: "Administrative cost" },
      { a: "1.00", r: "Courier" },
    ]);
    const cols = (
      await w.all(
        "select column_name c from information_schema.columns where table_name = 'cancellation_other_deductions'",
      )
    ).map((r) => r.c);
    expect(cols.filter((x) => /categ|type|kind/i.test(String(x)))).toEqual([]);
    await expect(w.openAsSA({ booking: b.id, others: [{ amount: 5 }] })).rejects.toThrow(
      /needs a reason/,
    );
    await expect(
      w.openAsSA({ booking: b.id, others: [{ amount: 5, reason: "x", category: "y" }] }),
    ).rejects.toThrow(/unexpected fields/);
    await expect(
      w.openAsSA({ booking: b.id, others: [{ amount: 0, reason: "x" }] }),
    ).rejects.toThrow(/greater than zero/);
  });
  it("the cancellation reason is mandatory free text (<= 1000)", async () => {
    const b = await booked(100);
    await expect(w.openAsSA({ booking: b.id, reason: "   " })).rejects.toThrow(
      /cancellation reason/,
    );
    await expect(w.openAsSA({ booking: b.id, reason: "x".repeat(1001) })).rejects.toThrow(
      /cancellation reason/,
    );
    const c = await w.openAsSA({ booking: b.id, reason: "  Customer relocated  " });
    expect((await w.one("select reason r from cancellation_cases where id = $1", [c.id])).r).toBe(
      "Customer relocated",
    );
  });
});

describe("refund calculation (exact; hold when deductions exceed the amount paid)", () => {
  it("refund = paid - commission - GST - sum(fees) - sum(others), exactly", async () => {
    const b = await booked();
    await w.pay(b.id, "1000.55");
    const c = await w.openAsSA({
      booking: b.id,
      commission: "100.10",
      commissionReason: "c",
      gstApplicable: true,
      gstAmount: "18.00",
      fees: [
        { amount: "50.25", description: "a" },
        { amount: "10.10", description: "b" },
      ],
      others: [{ amount: "5.05", reason: "o" }],
    });
    expect(await w.caseRow(c.id)).toMatchObject({
      state: "awaiting_approval",
      p: "1000.55",
      t: "183.50",
      r: "817.05",
      s: null,
    });
    expect(
      (
        await w.one(
          "select calculated_refund_amount::text r from cancellation_refund_summary where case_id = $1",
          [c.id],
        )
      ).r,
    ).toBe("817.05");
    expect(
      (
        await w.one(
          "select approved_refund_amount a from cancellation_refund_summary where case_id = $1",
          [c.id],
        )
      ).a,
    ).toBeNull();
  });
  it("no float drift (0.10 + 0.20 deductions on 0.30 paid = refund 0.00)", async () => {
    const b = await booked();
    await w.pay(b.id, "0.30");
    const c = await w.openAsSA({
      booking: b.id,
      commission: "0.10",
      commissionReason: "c",
      others: [{ amount: "0.20", reason: "o" }],
    });
    expect(await w.caseRow(c.id)).toMatchObject({
      state: "awaiting_approval",
      r: "0.00",
      t: "0.30",
    });
  });
  it("deductions EQUAL to the amount paid => refund 0.00 and awaiting_approval (not a hold)", async () => {
    const b = await booked(250);
    const c = await w.openAsSA({
      booking: b.id,
      others: [{ amount: 250, reason: "all retained" }],
    });
    expect(await w.caseRow(c.id)).toMatchObject({ state: "awaiting_approval", r: "0.00", s: null });
  });
  it("deductions GREATER than the amount paid => ON HOLD: refund NULL, shortfall recorded, never negative, never clamped", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({
      booking: b.id,
      others: [{ amount: "100.01", reason: "too much" }],
    });
    expect(c).toMatchObject({ state: "on_hold", refund_amount: null });
    expect(await w.caseRow(c.id)).toMatchObject({
      state: "on_hold",
      r: null,
      s: "0.01",
      p: "100.00",
      t: "100.01",
    });
    expect(
      await w.one(
        "select calculated_refund_amount r, shortfall_amount::text s from cancellation_refund_summary where case_id = $1",
        [c.id],
      ),
    ).toEqual({ r: null, s: "0.01" });
    expect(await w.count("cancellation_cases where refund_amount < 0")).toBe(0);
  });
  it("a Reserved booking (amount paid 0): zero deductions => refund 0.00 awaiting; any deduction => on hold (protects against future model changes)", async () => {
    const r1 = await w.booking("reserved");
    expect((await w.openAsSA({ booking: r1.id })).state).toBe("awaiting_approval");
    const r2 = await w.booking("reserved");
    const h = await w.openAsSA({ booking: r2.id, others: [{ amount: 1, reason: "x" }] });
    expect(h.state).toBe("on_hold");
    expect((await w.caseRow(h.id)).s).toBe("1.00");
    const r3 = await w.booking("reserved");
    expect(
      (await w.openAsSA({ booking: r3.id, commission: "0.01", commissionReason: "x" })).state,
    ).toBe("on_hold");
  });
  it("the paid basis snapshot splits manual and gateway and counts only posted payments", async () => {
    const b = await booked(100);
    await w.gatewayStates.posted(b.id, 25.5);
    await w.gatewayStates.created(b.id);
    await w.gatewayStates.failed(b.id);
    await w.gatewayStates.needsReview(b.id);
    const c = await w.openAsSA({ booking: b.id });
    expect(
      await w.one(
        "select paid_manual::text m, paid_gateway::text g, paid_total::text t, paid_count n from cancellation_cases where id = $1",
        [c.id],
      ),
    ).toEqual({ m: "100.00", g: "25.50", t: "125.50", n: 2 });
  });
  it("the calculation uses no price / outstanding / EMI total: a booking with an EMI schedule uses only its payments", async () => {
    const b = await w.booking("booked", "emi");
    const inst = await w.schedule(b.id, [
      [30, 999],
      [60, 999],
    ]);
    await w.pay(b.id, 50, inst[0]);
    const c = await w.openAsSA({ booking: b.id });
    expect(await w.caseRow(c.id)).toMatchObject({ p: "50.00", r: "50.00" });
    const src = String(
      (await w.one("select prosrc s from pg_proc where proname = 'rpc_open_cancellation_case'")).s,
    );
    expect(src).not.toMatch(/emi_instalments|outstanding|price|scheduled_total/i);
  });
});

describe("idempotency, uniqueness and replacement", () => {
  it("an exact replay (same key, same inputs, even with the rows in a different order) returns the same case and writes nothing", async () => {
    const b = await booked(500);
    const key = randomUUID();
    const a = await w.openAsSA({
      booking: b.id,
      key,
      fees: [
        { amount: 1, description: "a" },
        { amount: 2, description: "b" },
      ],
      others: [{ amount: 3, reason: "o" }],
    });
    const n = await w.count("cancellation_government_fees");
    const r = await w.openAsSA({
      booking: b.id,
      key,
      fees: [
        { amount: 2, description: "b" },
        { amount: 1, description: "a" },
      ],
      others: [{ amount: 3, reason: "o" }],
    });
    expect(r).toMatchObject({ id: a.id, replayed: true });
    expect(await w.count("cancellation_cases")).toBe(1);
    expect(await w.count("cancellation_government_fees")).toBe(n);
  });
  it("the same key with ANY changed detail is a conflict (reason, commission, GST, a fee, a deduction, the Red link)", async () => {
    const b = await booked(500);
    const key = randomUUID();
    const base = {
      booking: b.id,
      key,
      reason: "r",
      commission: 5,
      commissionReason: "c",
      fees: [{ amount: 1, description: "a" }],
    };
    await w.openAsSA(base);
    for (const patch of [
      { reason: "other" },
      { commission: 6 },
      { commissionReason: "z" },
      { gstApplicable: true, gstAmount: 1 },
      { fees: [{ amount: 1.01, description: "a" }] },
      { fees: [] },
      { others: [{ amount: 1, reason: "x" }] },
    ])
      await expect(w.openAsSA({ ...base, ...patch }), JSON.stringify(patch)).rejects.toThrow(
        /already used for a different cancellation case/,
      );
    expect(await w.count("cancellation_cases")).toBe(1);
  });
  it("a second open on a booking with an ACTIVE case (different key) is refused; after withdrawal a replacement opens", async () => {
    const b = await booked(500);
    const a = await w.openAsSA({ booking: b.id });
    await expect(w.openAsSA({ booking: b.id })).rejects.toThrow(
      /already has an open cancellation case/,
    );
    await w.asSA((q) => w.withdraw(q, a.id, "wrong deduction"));
    const r = await w.openAsSA({ booking: b.id, others: [{ amount: 10, reason: "corrected" }] });
    expect(r.id).not.toBe(a.id);
    expect((await w.caseRow(r.id)).state).toBe("awaiting_approval");
    expect(await w.count("cancellation_cases")).toBe(2);
  });
  it("two open attempts submitted together end with exactly ONE active case (the other is refused or replays)", async () => {
    const b = await booked(500);
    const k1 = randomUUID();
    const res = await Promise.allSettled([
      w.openAsSA({ booking: b.id, key: k1 }),
      w.openAsSA({ booking: b.id, key: randomUUID() }),
      w.openAsSA({ booking: b.id, key: k1 }),
    ]);
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(2); // the original and the exact replay of key k1
    expect(
      await w.count("cancellation_cases where state in ('awaiting_approval','on_hold','approved')"),
    ).toBe(1);
  });
  it("an on-hold case also blocks a second open (it is active)", async () => {
    const b = await booked(10);
    const h = await w.openAsSA({ booking: b.id, others: [{ amount: 11, reason: "x" }] });
    expect(h.state).toBe("on_hold");
    await expect(w.openAsSA({ booking: b.id })).rejects.toThrow(
      /already has an open cancellation case/,
    );
  });
});

describe("approval (one Super Admin approval; revalidates under lock)", () => {
  it("approves an awaiting case: actor and time written once; the booking and plot are NOT touched; no refund / ledger / receipt side effect", async () => {
    const b = await booked(300);
    const c = await w.openAsSA({ booking: b.id, commission: 30, commissionReason: "c" });
    const before = await w.moneyFingerprint();
    const r = await w.asSA((q) => w.approve(q, c.id, "Checked with the customer"));
    expect(r).toMatchObject({ state: "approved", replayed: false });
    const row = await w.one(
      "select approved_by, approved_at is not null has_t, approval_remark r from cancellation_cases where id = $1",
      [c.id],
    );
    expect(row).toEqual({
      approved_by: w.ids["Super Admin"],
      has_t: true,
      r: "Checked with the customer",
    });
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked", has_c: false });
    expect(await w.moneyFingerprint()).toBe(before);
    expect(
      (
        await w.one(
          "select approved_refund_amount::text a from cancellation_refund_summary where case_id = $1",
          [c.id],
        )
      ).a,
    ).toBe("270.00");
  });
  it("replay is safe: re-approving returns the existing approval (same actor / time), writes nothing", async () => {
    const b = await booked(300);
    const c = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.approve(q, c.id));
    const first = await w.one("select approved_at::text t from cancellation_cases where id = $1", [
      c.id,
    ]);
    const again = await w.asSA((q) => w.approve(q, c.id, "second remark ignored"));
    expect(again).toMatchObject({ state: "approved", replayed: true });
    expect(
      await w.one(
        "select approved_at::text t, approval_remark r from cancellation_cases where id = $1",
        [c.id],
      ),
    ).toEqual({ t: first.t, r: null });
  });
  it("an ON-HOLD case cannot be approved (conflict; stays on hold)", async () => {
    const b = await booked(10);
    const h = await w.openAsSA({ booking: b.id, others: [{ amount: 11, reason: "x" }] });
    await expect(w.asSA((q) => w.approve(q, h.id))).rejects.toThrow(
      /on hold cannot be approved; withdraw it/,
    );
    expect((await w.caseRow(h.id)).state).toBe("on_hold");
  });
  it("a WITHDRAWN case cannot be approved; an unknown case is not found", async () => {
    const b = await booked(10);
    const c = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.withdraw(q, c.id));
    await expect(w.asSA((q) => w.approve(q, c.id))).rejects.toThrow(/was withdrawn/);
    await expect(w.asSA((q) => w.approve(q, randomUUID()))).rejects.toThrow(/case not found/);
  });
  it("STALE BASIS at approval: a manual payment after opening makes approval refuse (nothing changes); re-opening fixes it", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    await w.pay(b.id, 50);
    await expect(w.asSA((q) => w.approve(q, c.id))).rejects.toThrow(
      /payments for this booking changed since the case was opened/,
    );
    expect((await w.caseRow(c.id)).state).toBe("awaiting_approval");
    await w.asSA((q) => w.withdraw(q, c.id));
    const n = await w.openAsSA({ booking: b.id });
    expect((await w.caseRow(n.id)).p).toBe("150.00");
    await w.asSA((q) => w.approve(q, n.id));
  });
  it("STALE BASIS at approval also when a gateway payment posts after opening (late success)", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    await w.gatewayStates.posted(b.id, 10);
    await expect(w.asSA((q) => w.approve(q, c.id))).rejects.toThrow(
      /payments for this booking changed/,
    );
  });
  it("a non-posted gateway state does NOT make the basis stale (nothing was recorded)", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    await w.gatewayStates.failed(b.id);
    await w.gatewayStates.needsReview(b.id);
    await w.asSA((q) => w.approve(q, c.id));
    expect((await w.caseRow(c.id)).state).toBe("approved");
  });
  it("a reserved booking confirmed after opening is still reserved|booked: approval stands", async () => {
    const r = await w.booking("reserved");
    const c = await w.openAsSA({ booking: r.id });
    await w.asRole(
      "Sales Admin",
      (q) => q("select public.rpc_confirm_booking($1, 100, 0, 'full')", [r.id]),
      { commit: true },
    );
    await w.asSA((q) => w.approve(q, c.id));
    expect((await w.caseRow(c.id)).state).toBe("approved");
  });
  it("two approvals submitted together: one approval, the other is a replay", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    const res = await Promise.all([
      w.asSA((q) => w.approve(q, c.id)),
      w.asSA((q) => w.approve(q, c.id)),
    ]);
    expect(res.map((x) => x.replayed).sort()).toEqual([false, true]);
    expect(await w.count("cancellation_cases where state = 'approved'")).toBe(1);
  });
});

describe("withdrawal (terminal, reason mandatory, no deletion)", () => {
  it("withdraws from awaiting_approval, on_hold and approved; the booking and plot are untouched; the row is kept", async () => {
    const b1 = await booked(100);
    const a = await w.openAsSA({ booking: b1.id });
    const b2 = await booked(10);
    const h = await w.openAsSA({ booking: b2.id, others: [{ amount: 11, reason: "x" }] });
    const b3 = await booked(100);
    const p = await w.openAsSA({ booking: b3.id });
    await w.asSA((q) => w.approve(q, p.id));
    for (const c of [a, h, p])
      expect(await w.asSA((q) => w.withdraw(q, c.id, "Customer stays"))).toMatchObject({
        state: "withdrawn",
        replayed: false,
      });
    for (const b of [b1, b2, b3])
      expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked" });
    expect(await w.count("cancellation_cases where state = 'withdrawn'")).toBe(3);
    expect(
      await w.one("select withdrawn_by, withdrawn_reason r from cancellation_cases where id = $1", [
        a.id,
      ]),
    ).toEqual({ withdrawn_by: w.ids["Super Admin"], r: "Customer stays" });
  });
  it("on_hold -> withdraw is the ONLY way out: no edit / recalculate / approve / any other transition exists for a held case", async () => {
    const b = await booked(10);
    const h = await w.openAsSA({ booking: b.id, others: [{ amount: 11, reason: "x" }] });
    await expect(w.asSA((q) => w.approve(q, h.id))).rejects.toThrow(/on hold/);
    const fns = (
      await w.all(
        "select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname ~* 'cancel|cancellation'",
      )
    )
      .map((r) => r.proname)
      .sort();
    expect(fns).toEqual([
      "rpc_approve_cancellation_case",
      "rpc_cancel_and_release",
      "rpc_open_cancellation_case",
      "rpc_withdraw_cancellation_case",
    ]); // no edit / recalculate function
    await w.asSA((q) => w.withdraw(q, h.id));
    expect((await w.caseRow(h.id)).state).toBe("withdrawn");
  });
  it("a reason is mandatory; replay returns the existing withdrawal; withdrawing a COMPLETED case is refused", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    await expect(w.asSA((q) => w.withdraw(q, c.id, "  "))).rejects.toThrow(/reason of 1 to 500/);
    await w.asSA((q) => w.withdraw(q, c.id, "first"));
    expect(await w.asSA((q) => w.withdraw(q, c.id, "second"))).toMatchObject({
      state: "withdrawn",
      replayed: true,
    });
    expect(
      (await w.one("select withdrawn_reason r from cancellation_cases where id = $1", [c.id])).r,
    ).toBe("first");
    const b2 = await booked(100);
    const c2 = await w.openAsSA({ booking: b2.id });
    await w.asSA((q) => w.approve(q, c2.id));
    await w.asSA((q) => w.execute(q, c2.id));
    await expect(w.asSA((q) => w.withdraw(q, c2.id))).rejects.toThrow(
      /completed cancellation cannot be withdrawn/,
    );
  });
  it("withdrawal and approval submitted together: exactly one wins, no half state", async () => {
    const b = await booked(100);
    const c = await w.openAsSA({ booking: b.id });
    const res = await Promise.allSettled([
      w.asSA((q) => w.approve(q, c.id)),
      w.asSA((q) => w.withdraw(q, c.id)),
    ]);
    const st = (await w.caseRow(c.id)).state;
    expect(["approved", "withdrawn"]).toContain(st);
    expect(res.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    // serialised either way: approve-then-withdraw keeps the approval on record; withdraw-then-approve refuses the approval
    const approveFailed = res[0].status === "rejected";
    if (st === "withdrawn" && approveFailed)
      expect(
        await w.one("select approved_at from cancellation_cases where id = $1", [c.id]),
      ).toEqual({ approved_at: null });
    if (st === "approved") expect(res[1].status).toBe("rejected");
  });
});

describe("Red EMI linkage (linked, never copied or modified; approval alone creates / approves / executes nothing)", () => {
  const redBooking = async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-40, 100],
      [-30, 100],
      [-20, 100],
      [30, 100],
    ]);
    await w.svc((q) => q("select public.rpc_run_emi_daily_check($1::date)", [day(0)]));
    const red = (await w.one("select id from emi_red_approvals where booking_id = $1", [b.id]))
      .id as string;
    return { b, red };
  };
  const decide = (id: string, d: "approved" | "rejected") =>
    w.asSA((q) => q("select public.rpc_decide_emi_red($1,$2,'remark') r", [id, d]));
  it("Red approval ONLY authorises: no case is created, the booking and plot are unchanged, the approval row is as decided", async () => {
    const { b, red } = await redBooking();
    await decide(red, "approved");
    expect(await w.count("cancellation_cases")).toBe(0);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked", has_c: false });
    expect((await w.one("select decision d from emi_red_approvals where id = $1", [red])).d).toBe(
      "approved",
    );
  });
  it("opening with an APPROVED Red approval links it (origin emi_red) and leaves the approval row byte-identical", async () => {
    const { b, red } = await redBooking();
    await decide(red, "approved");
    const before = await w.one("select p::text t from emi_red_approvals p where id = $1", [red]);
    const c = await w.openAsSA({ booking: b.id, red });
    expect(
      await w.one("select origin o, red_approval_id r from cancellation_cases where id = $1", [
        c.id,
      ]),
    ).toEqual({ o: "emi_red", r: red });
    expect(await w.one("select p::text t from emi_red_approvals p where id = $1", [red])).toEqual(
      before,
    );
    expect((await w.caseRow(c.id)).state).toBe("awaiting_approval"); // not approved automatically
  });
  it("a PENDING or REJECTED Red approval, another booking's approval, or an unknown one cannot be linked", async () => {
    const { b, red } = await redBooking();
    await expect(w.openAsSA({ booking: b.id, red })).rejects.toThrow(
      /Red EMI approval is not approved \(pending\)/,
    );
    await decide(red, "rejected");
    await expect(w.openAsSA({ booking: b.id, red })).rejects.toThrow(/not approved \(rejected\)/);
    const other = await booked(10);
    await expect(w.openAsSA({ booking: other.id, red })).rejects.toThrow(
      /belongs to a different booking/,
    );
    await expect(w.openAsSA({ booking: b.id, red: randomUUID() })).rejects.toThrow(
      /Red EMI approval was not found/,
    );
  });
  it("ONE Red approval backs at most one live case; a withdrawn case may be replaced", async () => {
    const { b, red } = await redBooking();
    await decide(red, "approved");
    const a = await w.openAsSA({ booking: b.id, red });
    await expect(w.openAsSA({ booking: b.id, red })).rejects.toThrow(
      /already has an open cancellation case|already backs a cancellation case/,
    );
    await w.asSA((q) => w.withdraw(q, a.id));
    const n = await w.openAsSA({ booking: b.id, red });
    expect(n.id).not.toBe(a.id);
    expect(await w.count("cancellation_cases where red_approval_id is not null")).toBe(2);
    expect(
      await w.count(
        "cancellation_cases where red_approval_id is not null and state <> 'withdrawn'",
      ),
    ).toBe(1);
  });
  it("a Reserved booking cannot carry a Red link (Red needs a booked booking)", async () => {
    const { red } = await redBooking();
    await decide(red, "approved");
    const r = await w.booking("reserved");
    await expect(w.openAsSA({ booking: r.id, red })).rejects.toThrow(
      /belongs to a different booking/,
    );
  });
});

describe("audit and isolation", () => {
  it("opening, approving and withdrawing are audited with the Super Admin as actor (case + every deduction row); replays and refusals add nothing", async () => {
    const b = await booked(100);
    const key = randomUUID();
    const c = await w.openAsSA({
      booking: b.id,
      key,
      fees: [{ amount: 1, description: "f" }],
      others: [{ amount: 2, reason: "o" }],
    });
    await w.openAsSA({
      booking: b.id,
      key,
      fees: [{ amount: 1, description: "f" }],
      others: [{ amount: 2, reason: "o" }],
    });
    await expect(w.asRole("Accounts", (q) => w.approve(q, c.id))).rejects.toThrow();
    await w.asSA((q) => w.approve(q, c.id));
    await w.asSA((q) => w.approve(q, c.id));
    await w.asSA((q) => w.withdraw(q, c.id));
    const a = await w.all(
      "select action, actor_id, entity_id from audit_logs where action ~ '^(cancellation|cancellation_cases|cancellation_government_fees|cancellation_other_deductions)\\.' order by id",
    );
    const names = a.map((x) => x.action);
    expect(names.filter((n) => n === "cancellation_cases.created")).toHaveLength(1);
    expect(names.filter((n) => n === "cancellation_cases.updated")).toHaveLength(2); // approved, withdrawn
    expect(names.filter((n) => n === "cancellation_government_fees.created")).toHaveLength(1);
    expect(names.filter((n) => n === "cancellation_other_deductions.created")).toHaveLength(1);
    for (const x of a) expect(x.actor_id).toBe(w.ids["Super Admin"]);
    const upd = await w.all(
      "select before, after from audit_logs where action = 'cancellation_cases.updated' order by id",
    );
    expect(upd[0].after).toMatchObject({ state: "approved" });
    expect(upd[1].after).toMatchObject({ state: "withdrawn" });
  });
  it("open / approve / withdraw create NO payment, ledger entry, receipt, receipt number, EMI allocation or gateway change, and no refund object exists", async () => {
    const b = await booked(100);
    await w.gatewayStates.posted(b.id, 5);
    const before = await w.moneyFingerprint();
    const c = await w.openAsSA({ booking: b.id, commission: 5, commissionReason: "x" });
    await w.asSA((q) => w.approve(q, c.id));
    await w.asSA((q) => w.withdraw(q, c.id));
    await w.openAsSA({ booking: b.id, others: [{ amount: 99999, reason: "hold" }] });
    expect(await w.moneyFingerprint()).toBe(before);
    expect(await w.count("refund_payments")).toBe(0); // 3D-D table exists but the workflow never writes it
    expect(await w.count("ledger_entry_types")).toBe(2); // 'payment' + 'refund' (3D-D, Q3); the workflow posts nothing
  });
});
