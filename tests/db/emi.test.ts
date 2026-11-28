// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3 / Sub-milestone 3C — EMI mechanics against an EXPLICIT schedule (FR-EMI-001/002/004/005/006/007, Fig. 12, Table 18).
 * PGlite + shim: proves SQL, constraints, triggers, RLS, grants, atomicity and the daily check logic. NOT the real stack; single
 * connection (parallelism is a hosted-only check). Nothing here decides CD-2 (price), CD-6 (schedule inputs), CD-8 (reset rules),
 * CD-9 (penalty) or CD-20 (notifications): the SUT must not either.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let emiBooking: string;
let fullBooking: string;
let reservedBooking: string;
let loginBooking: string;
let otherEmiBooking: string;
let cust: string;
let custOfLogin: string;
let mType: string;
let mMode: string;
let today: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + offset * 86_400_000),
  ); // IST calendar day, computed WITHOUT touching the database (PGlite has one connection)
const mk = (...pairs: [number, number | string][]) =>
  pairs.map(([off, amt], i) => ({ seq: i + 1, dueDate: day(off), amount: amt }));
const sched = (q: Q, inst: unknown, o: { booking?: string; customer?: string } = {}) =>
  q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb) r", [
    o.booking ?? emiBooking,
    o.customer ?? cust,
    JSON.stringify(inst),
  ]).then((r) => r.rows[0].r as { count: number; replayed: boolean });
const pay = (
  q: Q,
  o: Partial<{
    booking: string;
    customer: string;
    amount: unknown;
    inst: string | null;
    key: string;
    date: string;
    ref: string;
  }> = {},
) =>
  q("select public.rpc_record_payment($1,$2,$3,$4,$5,$6,$7,$8,$9) r", [
    o.booking ?? emiBooking,
    o.customer ?? cust,
    o.amount === undefined ? 100 : o.amount,
    mType,
    mMode,
    o.ref ?? "T",
    o.date ?? today,
    o.key ?? randomUUID(),
    o.inst ?? null,
  ]).then(
    (r) =>
      r.rows[0].r as {
        id: string;
        replayed: boolean;
        receipt_id: string;
        receipt_no: string;
        instalment_id: string | null;
      },
  );
const asAcc = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  asUser(db, ids["Accounts"], fn as never, c) as Promise<T>;
const asSA = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  asUser(db, ids["Super Admin"], fn as never, c) as Promise<T>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const count = async (t: string) => Number((await one(`select count(*)::int n from ${t}`)).n);
const instIds = async (booking = emiBooking) =>
  (
    await db.query<{ id: string }>(
      "select id from emi_instalments where booking_id = $1 order by seq",
      [booking],
    )
  ).rows.map((r) => r.id);
const audit = async (action: string) =>
  (await db.query("select * from audit_logs where action = $1 order by id", [action])).rows as {
    actor_id: string | null;
    entity_id: string;
    after: Record<string, unknown> | null;
    before: Record<string, unknown> | null;
  }[];
const health = async (asOf: string, booking = emiBooking) =>
  (
    await db.query(
      "select instalment_count, missed_total, missed_run, colour from app.emi_health_as_of($1::date) where booking_id = $2",
      [asOf, booking],
    )
  ).rows[0] as {
    instalment_count: number;
    missed_total: number;
    missed_run: number;
    colour: string | null;
  };
const runJob = (q: Q, asOf: string) =>
  q("select public.rpc_run_emi_daily_check($1::date) r", [asOf]).then(
    (r) =>
      r.rows[0].r as {
        already_processed: boolean;
        bookings_evaluated: number;
        transitions: number;
        red_requests: number;
      },
  );
const svc = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  withRole(db, "service_role", null, fn as never, c) as Promise<T>;
const state = async (id: string) =>
  (
    await db.query(
      "select status, paid_amount::text p, remaining_amount::text r, is_missed, paid_on_time from emi_instalment_state where id = $1",
      [id],
    )
  ).rows[0] as {
    status: string;
    p: string;
    r: string;
    is_missed: boolean;
    paid_on_time: boolean | null;
  };

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  today = day(0);
  const proj = (
    await db.query<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")
  ).rows[0].id;
  const plot = async (no: string) =>
    (
      await db.query<{ id: string }>(
        "insert into plots (project_id, plot_no) values ($1,$2) returning id",
        [proj, no],
      )
    ).rows[0].id;
  const src = (
    await db.query<{ id: string }>(
      "select id from master_items where master_type = 'customer_source' limit 1",
    )
  ).rows[0].id;
  const mkc = async (n: string, u?: string) =>
    (
      await db.query<{ id: string }>(
        "insert into customers (name, source_id, user_id) values ($1,$2,$3) returning id",
        [n, src, u ?? null],
      )
    ).rows[0].id;
  cust = await mkc("Asha Verma");
  custOfLogin = await mkc("Cara Customer", ids["Customer"]);
  const sa = <T>(fn: (q: Q) => Promise<T>) =>
    asUser(db, ids["Sales Admin"], fn as never, { commit: true }) as Promise<T>;
  const book = async (no: string, c: string, plan: string | null) => {
    const id = await sa((q) =>
      q("select public.rpc_reserve_plot($1,$2) id", [no, c]).then((r) => r.rows[0].id as string),
    );
    if (plan) await sa((q) => q("select public.rpc_confirm_booking($1, 2500, 0, $2)", [id, plan]));
    return id;
  };
  emiBooking = await book(await plot("P1"), cust, "emi");
  fullBooking = await book(await plot("P2"), cust, "full");
  reservedBooking = await book(await plot("P3"), cust, null);
  loginBooking = await book(await plot("P4"), custOfLogin, "emi");
  otherEmiBooking = await book(await plot("P5"), cust, "emi");
  const m = async (t: string, l: string) =>
    (
      await db.query<{ id: string }>(
        "insert into master_items (master_type, label) values ($1,$2) returning id",
        [t, l],
      )
    ).rows[0].id;
  mType = await m("payment_type", "ZZ-TEST Type");
  mMode = await m("payment_mode", "ZZ-TEST Mode");
});
afterEach(async () => {
  await db.close();
});

describe("explicit schedule (no generator, no price, no inference)", () => {
  it("nothing creates a schedule automatically: bookings, confirmations and payments leave emi tables empty", async () => {
    await asAcc(async (q) => pay(q), { commit: true });
    for (const t of [
      "emi_instalments",
      "emi_allocations",
      "emi_status_history",
      "emi_check_runs",
      "emi_red_approvals",
    ])
      expect(await count(t), t).toBe(0);
  });
  it("Super Admin and Accounts create a schedule from the instalments THEY supply; stored exactly, audited once per row", async () => {
    const r = await asAcc(
      (q) =>
        sched(q, [
          { seq: 1, dueDate: "2027-01-10", amount: 1000.5 },
          { seq: 2, dueDate: "2027-02-10", amount: "999.50" },
          { seq: 3, dueDate: "2027-03-10", amount: 1 },
        ]),
      { commit: true },
    );
    expect(r).toEqual({ count: 3, replayed: false });
    const rows = (
      await db.query(
        "select seq, due_date::text d, amount::text a, created_by, customer_id from emi_instalments order by seq",
      )
    ).rows;
    expect(rows).toEqual([
      { seq: 1, d: "2027-01-10", a: "1000.50", created_by: ids["Accounts"], customer_id: cust },
      { seq: 2, d: "2027-02-10", a: "999.50", created_by: ids["Accounts"], customer_id: cust },
      { seq: 3, d: "2027-03-10", a: "1.00", created_by: ids["Accounts"], customer_id: cust },
    ]);
    expect((await audit("emi_instalments.created")).length).toBe(3);
    await asSA(
      (q) => sched(q, [{ seq: 1, dueDate: "2027-01-10", amount: 5 }], { booking: otherEmiBooking }),
      { commit: true },
    );
    expect(await count("emi_instalments")).toBe(4);
  });
  it("the instalments are NOT checked against any price or total (CD-2): any positive amounts are accepted", async () => {
    await asAcc(
      (q) =>
        sched(q, [
          { seq: 1, dueDate: "2027-01-10", amount: 0.01 },
          { seq: 2, dueDate: "2027-02-10", amount: 999999999999.99 },
        ]),
      { commit: true },
    );
    expect(await count("emi_instalments")).toBe(2);
  });
  it("is refused for roles without emi.add: Management, Sales Admin (view), Advisor, Investor, Customer — and anon", async () => {
    const inst = mk([30, 10]);
    for (const r of [
      "Management",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => sched(q, inst)),
        /not allowed to create EMI schedules/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) => sched(q, inst)),
      /permission denied/i,
    );
    expect(await count("emi_instalments")).toBe(0);
  });
  it("refuses a holder of emi.add whose scope is not 'all' (fails closed)", async () => {
    await db.query(
      "update role_permissions set data_scope = 'own' where role_id = (select id from roles where name = 'Accounts') and module_key = 'emi'",
    );
    await expectDbError(
      asAcc(async (q) => sched(q, mk([30, 10]))),
      /not allowed to create EMI schedules/i,
    );
  });
  it("refuses an unknown booking, a mismatched customer, a non-EMI plan and an unconfirmed reservation", async () => {
    const inst = mk([30, 10]);
    await expectDbError(
      asAcc((q) => sched(q, inst, { booking: "00000000-0000-4000-8000-000000000000" })),
      /booking not found/i,
    );
    await expectDbError(
      asAcc((q) => sched(q, inst, { customer: custOfLogin })),
      /does not match the booking/i,
    );
    await expectDbError(
      asAcc((q) => sched(q, inst, { booking: fullBooking })),
      /EMI payment plan/i,
    );
    await expectDbError(
      asAcc((q) => sched(q, inst, { booking: reservedBooking })),
      /confirmed booking/i,
    );
    expect(await count("emi_instalments")).toBe(0);
  });
  it("refuses invalid shapes: not a list, empty, too many", async () => {
    for (const bad of [{}, "x", null])
      await expectDbError(
        asAcc((q) =>
          q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
            emiBooking,
            cust,
            JSON.stringify(bad),
          ]),
        ),
        /supply the instalments as a list/i,
      );
    await expectDbError(
      asAcc((q) => sched(q, [])),
      /between 1 and 360/i,
    );
    await expectDbError(
      asAcc((q) =>
        sched(
          q,
          Array.from({ length: 361 }, (_, i) => ({ seq: i + 1, dueDate: "2027-01-01", amount: 1 })),
        ),
      ),
      /between 1 and 360/i,
    );
  });
  it("refuses bad sequence numbers (must be 1..n in order), bad amounts, bad dates and non-increasing dates — atomically", async () => {
    const e = (inst: unknown, re: RegExp) =>
      expectDbError(
        asAcc((q) => sched(q, inst)),
        re,
      );
    await e([{ seq: 2, dueDate: "2027-01-10", amount: 5 }], /must be numbered 1 in order/i);
    await e(
      [
        { seq: 1, dueDate: "2027-01-10", amount: 5 },
        { seq: 1, dueDate: "2027-02-10", amount: 5 },
      ],
      /must be numbered 2 in order/i,
    );
    await e(
      [
        { seq: 1, dueDate: "2027-01-10", amount: 5 },
        { seq: 3, dueDate: "2027-02-10", amount: 5 },
      ],
      /must be numbered 2 in order/i,
    );
    for (const amount of [0, -1, 1.005, "10.999", "abc", null, "1e3", 1000000000000])
      await e(
        [{ seq: 1, dueDate: "2027-01-10", amount }],
        /amount above 0 with at most 2 decimal places/i,
      );
    await e([{ seq: 1, dueDate: "2027-01-10" }], /amount above 0/i);
    for (const dueDate of ["2027-13-01", "2027-02-31", "10/01/2027", "", null])
      await e([{ seq: 1, dueDate, amount: 5 }], /due date/i);
    await e(
      [
        { seq: 1, dueDate: "2027-02-10", amount: 5 },
        { seq: 2, dueDate: "2027-02-10", amount: 5 },
      ],
      /due dates must increase/i,
    );
    await e(
      [
        { seq: 1, dueDate: "2027-02-10", amount: 5 },
        { seq: 2, dueDate: "2027-01-10", amount: 5 },
      ],
      /due dates must increase/i,
    );
    await e(
      [
        { seq: 1, dueDate: "2027-01-10", amount: 5 },
        { seq: 2, dueDate: "2027-02-10", amount: 5 },
        { seq: 3, dueDate: "2027-02-30", amount: 5 },
      ],
      /invalid due date/i,
    );
    expect(await count("emi_instalments")).toBe(0); // the third-row failures rolled the first two back
    expect((await audit("emi_instalments.created")).length).toBe(0);
  });
  it("is idempotent: the identical request replays; anything else is refused (amendments are not defined)", async () => {
    const inst = mk([30, 10], [60, 20]);
    await asAcc(async (q) => sched(q, inst), { commit: true });
    expect(await asAcc(async (q) => sched(q, inst), { commit: true })).toEqual({
      count: 2,
      replayed: true,
    });
    expect(await count("emi_instalments")).toBe(2);
    expect((await audit("emi_instalments.created")).length).toBe(2);
    await expectDbError(
      asAcc((q) => sched(q, [{ ...inst[0], amount: 11 }, inst[1]])),
      /already has an EMI schedule/i,
    );
    await expectDbError(
      asAcc((q) => sched(q, [inst[0]])),
      /already has an EMI schedule/i,
    );
    await expectDbError(
      asAcc((q) => sched(q, [...inst, { seq: 3, dueDate: "2030-01-01", amount: 1 }])),
      /already has an EMI schedule/i,
    );
  });
  it("the database itself refuses to add an instalment to an existing schedule later (even for the owner) and keeps numbering gap-free", async () => {
    await asAcc(async (q) => sched(q, mk([30, 10], [60, 10])), { commit: true });
    await expectDbError(
      db.query(
        "insert into emi_instalments (booking_id, customer_id, seq, due_date, amount, created_by) values ($1,$2,3,'2031-01-01',5,$3)",
        [emiBooking, cust, ids["Accounts"]],
      ),
      /already has an EMI schedule/i,
    );
    await expectDbError(
      db.query(
        "insert into emi_instalments (booking_id, customer_id, seq, due_date, amount, created_by) values ($1,$2,2,'2031-01-01',5,$3)",
        [otherEmiBooking, cust, ids["Accounts"]],
      ),
      /without gaps|duplicate/i,
    );
  });
  it("uses NUMERIC(14,2) everywhere and no floating-point column", async () => {
    const cols = (
      await db.query(
        "select table_name, column_name, data_type, numeric_precision p, numeric_scale s from information_schema.columns where table_schema = 'public' and table_name in ('emi_instalments','emi_allocations','emi_instalment_state') and column_name in ('amount','paid_amount','remaining_amount')",
      )
    ).rows;
    expect(cols.length).toBe(5);
    for (const c of cols) expect(c).toMatchObject({ data_type: "numeric", p: 14, s: 2 });
    expect(
      (
        await db.query(
          "select count(*)::int n from information_schema.columns where table_schema = 'public' and table_name like 'emi_%' and data_type in ('real','double precision','money')",
        )
      ).rows[0],
    ).toEqual({ n: 0 });
  });
});

describe("payment → instalment allocation (explicit, atomic, never twice)", () => {
  it("an instalment payment creates payment + ledger entry + receipt + allocation in ONE transaction; status follows the facts", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100], [60, 100])), { commit: true });
    const [i1] = await instIds();
    const r = await asAcc(async (q) => pay(q, { amount: 40, inst: i1 }), { commit: true });
    expect(r).toMatchObject({ replayed: false, instalment_id: i1 });
    expect(await count("payments")).toBe(1);
    expect(await count("ledger_entries")).toBe(1);
    expect(await count("receipts")).toBe(1);
    expect(
      await one(
        "select amount::text a, payment_id, booking_id, customer_id, instalment_id, payment_date::text d from emi_allocations",
      ),
    ).toMatchObject({
      a: "40.00",
      payment_id: r.id,
      booking_id: emiBooking,
      customer_id: cust,
      instalment_id: i1,
      d: today,
    });
    expect(await state(i1)).toMatchObject({
      status: "partial",
      p: "40.00",
      r: "60.00",
      is_missed: false,
    });
    expect((await audit("emi_allocations.created")).length).toBe(1);
  });
  it("PARTIAL payments are supported (Table 20 paid_amount): they accumulate and an exact final payment marks it paid", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100])), { commit: true });
    const [i1] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 30.25, inst: i1 }), { commit: true });
    await asAcc(async (q) => pay(q, { amount: 30, inst: i1 }), { commit: true });
    expect(await state(i1)).toMatchObject({ status: "partial", p: "60.25", r: "39.75" });
    await asAcc(async (q) => pay(q, { amount: 39.75, inst: i1 }), { commit: true });
    expect(await state(i1)).toMatchObject({ status: "paid", p: "100.00", r: "0.00" });
  });
  it("OVER-ALLOCATION is rejected (no carry-forward is invented) and rolls back payment, ledger entry, receipt and allocation", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100])), { commit: true });
    const [i1] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 90, inst: i1 }), { commit: true });
    const before = {
      p: await count("payments"),
      l: await count("ledger_entries"),
      r: await count("receipts"),
      a: await count("emi_allocations"),
      seq: (await one("select last_seq::int s from receipt_counters")).s,
    };
    await expectDbError(
      asAcc((q) => pay(q, { amount: 10.01, inst: i1 })),
      /exceeds the amount still due/i,
    );
    expect({
      p: await count("payments"),
      l: await count("ledger_entries"),
      r: await count("receipts"),
      a: await count("emi_allocations"),
      seq: (await one("select last_seq::int s from receipt_counters")).s,
    }).toEqual(before);
    await expectDbError(
      asAcc(async (q) => pay(q, { amount: 100.01, inst: i1 })),
      /exceeds/i,
    );
    await asAcc(async (q) => pay(q, { amount: 10, inst: i1 }), { commit: true });
    await expectDbError(
      asAcc((q) => pay(q, { amount: 0.01, inst: i1 })),
      /exceeds/i,
    ); // fully paid: nothing more can be allocated
  });
  it("a replay returns the original payment and does NOT allocate again; the same key with another instalment / details is a conflict", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100], [60, 100])), { commit: true });
    const [i1, i2] = await instIds();
    const key = randomUUID();
    const a = await asAcc(async (q) => pay(q, { amount: 50, inst: i1, key }), { commit: true });
    const b = await asAcc(async (q) => pay(q, { amount: 50, inst: i1, key }), { commit: true });
    expect(b).toMatchObject({
      id: a.id,
      replayed: true,
      instalment_id: i1,
      receipt_no: a.receipt_no,
    });
    expect(await count("emi_allocations")).toBe(1);
    expect((await state(i1)).p).toBe("50.00");
    await expectDbError(
      asAcc((q) => pay(q, { amount: 50, inst: i2, key })),
      /already used for a different payment/i,
    );
    await expectDbError(
      asAcc((q) => pay(q, { amount: 50, inst: null, key })),
      /already used for a different payment/i,
    );
    expect((await audit("emi_allocations.created")).length).toBe(1);
  });
  it("a payment without an instalment behaves exactly as before and allocates nothing (3A/3B unchanged)", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100])), { commit: true });
    const r = await asAcc(async (q) => pay(q, { amount: 55 }), { commit: true });
    expect(r.instalment_id).toBeNull();
    expect(await count("emi_allocations")).toBe(0);
    expect(r.receipt_no).toBe("DEV-RCPT-000001");
  });
  it("refuses an instalment of another booking, an unknown instalment, and a caller without emi.add — without writing anything", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100])), { commit: true });
    await asAcc(
      (q) =>
        sched(q, [{ seq: 1, dueDate: "2027-01-10", amount: 100 }], { booking: otherEmiBooking }),
      { commit: true },
    );
    const [i1] = await instIds();
    const [o1] = await instIds(otherEmiBooking);
    await expectDbError(
      asAcc((q) => pay(q, { amount: 10, inst: o1 })),
      /instalment not found for this booking/i,
    );
    await expectDbError(
      asAcc((q) => pay(q, { amount: 10, inst: "00000000-0000-4000-8000-000000000000" })),
      /instalment not found/i,
    );
    await db.query(
      "update role_permissions set can_add = false where role_id = (select id from roles where name = 'Accounts') and module_key = 'emi'",
    );
    await expectDbError(
      asAcc((q) => pay(q, { amount: 10, inst: i1 })),
      /not allowed to apply a payment to an EMI instalment/i,
    );
    await asAcc(async (q) => pay(q, { amount: 10 }), { commit: true }); // a plain payment is still fine for that role
    expect(await count("emi_allocations")).toBe(0);
    expect(await count("payments")).toBe(1);
  });
  it("the database proves an allocation matches its payment (booking, customer, amount) and cannot exceed the instalment — even for the owner", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100])), { commit: true });
    const [i1] = await instIds();
    const r = await asAcc(async (q) => pay(q, { amount: 40 }), { commit: true });
    const ins = (amount: number, inst = i1) =>
      db.query(
        "insert into emi_allocations (payment_id, instalment_id, booking_id, customer_id, amount) values ($1,$2,$3,$4,$5)",
        [r.id, inst, emiBooking, cust, amount],
      );
    await expectDbError(ins(41), /foreign key/i); // amount differs from the payment
    await expectDbError(ins(40, "00000000-0000-4000-8000-000000000000"), /foreign key/i);
    await ins(40);
    await expectDbError(ins(40), /duplicate key|emi_allocations_payment_id_key/i); // one allocation per payment
  });
  it("receipt layout v2: the receipt of an allocated payment records the instalment number / count (allocation runs before the receipt)", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100], [60, 100], [90, 100])), { commit: true });
    const [, i2] = await instIds();
    const r = await asAcc(async (q) => pay(q, { amount: 40, inst: i2 }), { commit: true });
    const s = (await one("select snapshot from receipts where id = $1", [r.receipt_id]))
      .snapshot as Record<string, unknown>;
    expect(s).toMatchObject({ emi_seq: 2, emi_count: 3, amount: "40.00" });
    // a plain (unallocated) payment carries no instalment number
    const plain = await asAcc(async (q) => pay(q, { amount: 5 }), { commit: true });
    expect(
      (await one("select snapshot from receipts where id = $1", [plain.receipt_id])).snapshot,
    ).toMatchObject({ emi_seq: null, emi_count: null });
  });
  it("receipt layout v2: an over-allocation still rolls back the payment, the ledger entry and the receipt together", async () => {
    await asAcc(async (q) => sched(q, mk([30, 100])), { commit: true });
    const [i1] = await instIds();
    await expectDbError(
      asAcc((q) => pay(q, { amount: 150, inst: i1 })),
      /exceeds the amount still due/i,
    );
    expect(await count("payments")).toBe(0);
    expect(await count("ledger_entries")).toBe(0);
    expect(await count("receipts")).toBe(0);
    expect(await count("emi_allocations")).toBe(0);
  });
});

describe("instalment state and the SRS colours (exact, derived — never typed)", () => {
  it("pending / partial / paid / overdue and the 'has passed' boundary (due today is NOT yet missed; yesterday is)", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 100], [-1, 100], [0, 100], [1, 100], [30, 100])), {
      commit: true,
    });
    const [a, b, c, d, e] = await instIds();
    expect(await Promise.all([a, b, c, d, e].map(async (i) => (await state(i)).status))).toEqual([
      "overdue",
      "overdue",
      "pending",
      "pending",
      "pending",
    ]);
    expect((await state(c)).is_missed).toBe(false); // due today
    expect((await state(b)).is_missed).toBe(true); // due yesterday
    await asAcc(async (q) => pay(q, { amount: 100, inst: a }), { commit: true });
    await asAcc(async (q) => pay(q, { amount: 10, inst: b }), { commit: true });
    await asAcc(async (q) => pay(q, { amount: 10, inst: d }), { commit: true });
    expect(await Promise.all([a, b, c, d, e].map(async (i) => (await state(i)).status))).toEqual([
      "paid",
      "overdue",
      "pending",
      "partial",
      "pending",
    ]);
    expect((await state(b)).is_missed).toBe(true); // a part-payment is still "not fully paid" (Fig. 12)
    expect((await state(a)).is_missed).toBe(false);
  });
  it("tracks whether an instalment was paid on time (EMI-001)", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 100], [-5, 100], [30, 100])), {
      commit: true,
    });
    const [a, b, c] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 100, inst: a, date: day(-12) }), {
      commit: true,
    }); // before the due date
    await asAcc(async (q) => pay(q, { amount: 100, inst: b, date: day(-1) }), {
      commit: true,
    }); // after the due date
    await asAcc(async (q) => pay(q, { amount: 100, inst: c, date: today }), { commit: true });
    expect((await state(a)).paid_on_time).toBe(true);
    expect((await state(b)).paid_on_time).toBe(false);
    expect((await state(c)).paid_on_time).toBe(true);
  });
  it("Green: no past-due instalment is unpaid (all future, or all paid)", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 50], [30, 50])), { commit: true });
    expect(await health(today)).toMatchObject({ colour: "orange", missed_total: 1, missed_run: 1 });
    await asAcc(async (q) => pay(q, { amount: 50, inst: null as never }), { commit: true });
    const [a] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 50, inst: a }), { commit: true });
    expect(await health(today)).toMatchObject({
      colour: "green",
      missed_total: 0,
      missed_run: 0,
      instalment_count: 2,
    });
    expect(await health(day(-20))).toMatchObject({ colour: "green" }); // before anything fell due
  });
  it("Orange / Yellow / Red = 1 / 2 / 3 consecutive missed (Table 18); four stays Red", async () => {
    await asAcc(async (q) => sched(q, mk([-40, 10], [-30, 10], [-20, 10], [-10, 10], [30, 10])), {
      commit: true,
    });
    const at = async (n: number) => await health(day(-40 + 10 * n - 5 + 10 - 10 + 0)); // placeholder to keep types simple
    void at;
    expect(await health(day(-35))).toMatchObject({
      colour: "orange",
      missed_total: 1,
      missed_run: 1,
    }); // seq 1 past due
    expect(await health(day(-25))).toMatchObject({
      colour: "yellow",
      missed_total: 2,
      missed_run: 2,
    });
    expect(await health(day(-15))).toMatchObject({
      colour: "red",
      missed_total: 3,
      missed_run: 3,
    });
    expect(await health(today)).toMatchObject({ colour: "red", missed_total: 4, missed_run: 4 });
  });
  it("boundary: as-of equal to the due date is not missed; one day later is", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 10])), { commit: true });
    expect(await health(day(-10))).toMatchObject({ colour: "green" });
    expect(await health(day(-9))).toMatchObject({ colour: "orange" });
  });
  it("earlier instalments paid, later ones missed: the run is counted from the latest past-due back to the paid one", async () => {
    await asAcc(async (q) => sched(q, mk([-40, 10], [-30, 10], [-20, 10], [-10, 10])), {
      commit: true,
    });
    const [a, b] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 10, inst: a, date: day(-41) }), {
      commit: true,
    });
    await asAcc(async (q) => pay(q, { amount: 10, inst: b, date: day(-31) }), {
      commit: true,
    });
    expect(await health(today)).toMatchObject({ colour: "yellow", missed_total: 2, missed_run: 2 });
  });
  it("CD-8: when missed instalments are NOT one run ending at the latest past-due instalment, no colour is invented (NULL = needs a rule)", async () => {
    await asAcc(async (q) => sched(q, mk([-30, 10], [-20, 10], [-10, 10])), { commit: true });
    const [a, b] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 10, inst: b, date: day(-19) }), {
      commit: true,
    }); // middle one paid: gap
    expect(await health(today)).toMatchObject({ colour: null, missed_total: 2, missed_run: 1 });
    await asAcc(async (q) => pay(q, { amount: 10, inst: a }), { commit: true }); // seq1 paid late; seq3 still missed
    expect(await health(today)).toMatchObject({ colour: "orange", missed_total: 1, missed_run: 1 });
    // latest past-due paid but an earlier one is not: also undecided
    const c = (await instIds())[2];
    await asAcc(async (q) => pay(q, { amount: 10, inst: c }), { commit: true });
    expect(await health(today)).toMatchObject({ colour: "green" });
  });
  it("a colour is never stored on an instalment and users cannot type one: the derived views have no writable colour", async () => {
    expect(
      (
        await db.query(
          "select column_name from information_schema.columns where table_name in ('emi_instalments','emi_allocations') and column_name ~ 'colour|color|status|paid_amount'",
        )
      ).rows,
    ).toEqual([]);
  });
  it("the live view agrees with the function as of today", async () => {
    await asAcc(async (q) => sched(q, mk([-20, 10], [-10, 10])), { commit: true });
    expect(
      await asAcc(async (q) =>
        q("select colour, missed_total from booking_emi_health where booking_id = $1", [
          emiBooking,
        ]).then((r) => r.rows[0]),
      ),
    ).toEqual({ colour: "yellow", missed_total: 2 });
  });
});

describe("daily check (Fig. 12): idempotent, forward-only, no side effects beyond the SRS", () => {
  it("first run records every booking's state once, creates a Red request once, and writes explicit audit events", async () => {
    await asAcc(async (q) => sched(q, mk([-40, 10], [-30, 10], [-20, 10], [30, 10])), {
      commit: true,
    });
    await asAcc(
      (q) => sched(q, [{ seq: 1, dueDate: "2099-01-01", amount: 5 }], { booking: otherEmiBooking }),
      { commit: true },
    );
    const r = await svc((q) => runJob(q, today), { commit: true });
    expect(r).toMatchObject({
      already_processed: false,
      bookings_evaluated: 2,
      transitions: 2,
      red_requests: 1,
    });
    expect(
      (
        await db.query(
          "select booking_id, colour, missed_run, missed_total from emi_status_history order by colour",
        )
      ).rows,
    ).toEqual([
      { booking_id: otherEmiBooking, colour: "green", missed_run: 0, missed_total: 0 },
      { booking_id: emiBooking, colour: "red", missed_run: 3, missed_total: 3 },
    ]);
    expect(
      await one(
        "select booking_id, customer_id, decision, requested_for_date::text d from emi_red_approvals",
      ),
    ).toMatchObject({ booking_id: emiBooking, customer_id: cust, decision: "pending", d: today });
    expect(
      await one(
        "select run_date::text d, bookings_evaluated, transitions, red_requests from emi_check_runs",
      ),
    ).toEqual({ d: today, bookings_evaluated: 2, transitions: 2, red_requests: 1 });
    expect((await audit("emi.status_changed")).length).toBe(2);
    expect((await audit("emi.red_requested")).length).toBe(1);
    expect((await audit("emi.daily_check_completed")).length).toBe(1);
    expect((await audit("emi.status_changed")).every((a) => a.actor_id === null)).toBe(true);
  });
  it("retrying the same date changes nothing (no duplicate history, request or audit)", async () => {
    await asAcc(async (q) => sched(q, mk([-40, 10], [-30, 10], [-20, 10])), { commit: true });
    await svc((q) => runJob(q, today), { commit: true });
    const snap = async () => [
      await count("emi_status_history"),
      await count("emi_red_approvals"),
      await count("emi_check_runs"),
      Number(
        (
          await db.query<{ n: number }>(
            "select count(*)::int n from audit_logs where action like 'emi.%'",
          )
        ).rows[0].n,
      ),
    ];
    const before = await snap();
    const again = await svc((q) => runJob(q, today), { commit: true });
    expect(again).toMatchObject({
      already_processed: true,
      bookings_evaluated: 1,
      transitions: 1,
      red_requests: 1,
    });
    expect(await snap()).toEqual(before);
  });
  it("a later date records a transition only when the colour actually changed; an unchanged state adds nothing", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 10], [-5, 10], [20, 10])), { commit: true });
    await svc((q) => runJob(q, day(-9)), { commit: true }); // one missed -> orange
    expect((await db.query("select colour from emi_status_history")).rows).toEqual([
      { colour: "orange" },
    ]);
    const r2 = await svc((q) => runJob(q, day(-8)), { commit: true }); // nothing changed
    expect(r2).toMatchObject({ already_processed: false, transitions: 0 });
    expect(await count("emi_status_history")).toBe(1);
    await svc((q) => runJob(q, day(-4)), { commit: true }); // second instalment fell due -> yellow
    expect((await db.query("select colour from emi_status_history order by as_of")).rows).toEqual([
      { colour: "orange" },
      { colour: "yellow" },
    ]);
    expect((await audit("emi.status_changed")).length).toBe(2);
    expect((await audit("emi.status_changed"))[1].after).toMatchObject({
      from_colour: "orange",
      to_colour: "yellow",
      missed_total: 2,
    });
  });
  it("never touches instalments or payments (facts only): paid and future instalments are unchanged", async () => {
    await asAcc(async (q) => sched(q, mk([-20, 10], [-10, 10], [30, 10])), { commit: true });
    const [a] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 10, inst: a }), { commit: true });
    const h = async () =>
      JSON.stringify([
        (await db.query("select i::text from emi_instalments i order by seq")).rows,
        (await db.query("select p::text from payments p")).rows,
        (await db.query("select a::text from emi_allocations a")).rows,
      ]);
    const before = await h();
    await svc((q) => runJob(q, today), { commit: true });
    expect(await h()).toBe(before);
    expect((await state((await instIds())[2])).status).toBe("pending");
  });
  it("only moves forward and never into the future", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 10])), { commit: true });
    await expectDbError(
      svc((q) => runJob(q, "2999-01-01")),
      /cannot be in the future/i,
    );
    await svc((q) => runJob(q, today), { commit: true });
    await expectDbError(
      svc((q) => runJob(q, "2020-01-01")),
      /must move forward/i,
    );
  });
  it("a Red booking gets ONE request and none again — even after a rejection (re-request is undefined: CD-8)", async () => {
    await asAcc(async (q) => sched(q, mk([-40, 10], [-30, 10], [-20, 10], [-10, 10])), {
      commit: true,
    });
    await svc((q) => runJob(q, day(-15)), { commit: true });
    const rid = (await one("select id from emi_red_approvals")).id as string;
    await asSA(
      async (q) => q("select public.rpc_decide_emi_red($1,'rejected','keep tracking')", [rid]),
      {
        commit: true,
      },
    );
    await svc((q) => runJob(q, today), { commit: true });
    expect(await count("emi_red_approvals")).toBe(1);
  });
  it("the job is service-role only; scheduling is explicit and a no-op without pg_cron; the cron setting is a flagged placeholder", async () => {
    for (const role of ["Super Admin", "Accounts"] as const)
      await expectDbError(
        asUser(db, ids[role], (q) => runJob(q, today)),
        /permission denied/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) => runJob(q, today)),
      /permission denied/i,
    );
    await expectDbError(
      asSA((q) => q("select public.rpc_schedule_emi_daily_check()")),
      /permission denied/i,
    );
    expect(
      await svc(async (q) =>
        q("select public.rpc_schedule_emi_daily_check() r").then((r) => r.rows[0].r as string),
      ),
    ).toMatch(/pg_cron is not available/);
    expect(
      await one(
        "select value, is_placeholder, description from settings where key = 'emi.daily_check_cron'",
      ),
    ).toMatchObject({ value: "0 19 * * *", is_placeholder: true });
    expect(
      String(
        (await one("select description from settings where key = 'emi.daily_check_cron'"))
          .description,
      ),
    ).toMatch(/PLACEHOLDER/);
  });
  it("sends no notification and applies no penalty (no such tables / columns exist)", async () => {
    expect(
      (
        await db.query(
          "select tablename from pg_tables where schemaname = 'public' and tablename ~ 'notification|penalt'",
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await db.query(
          "select column_name from information_schema.columns where table_name like 'emi_%' and column_name ~* 'penalt|interest|late_fee|rate'",
        )
      ).rows,
    ).toEqual([]);
  });
});

async function makeRed() {
  await asAcc(async (q) => sched(q, mk([-40, 10], [-30, 10], [-20, 10])), { commit: true });
  await svc((q) => runJob(q, today), { commit: true });
  return (await one("select id from emi_red_approvals")).id as string;
}
const decide = (q: Q, id: string, d: string, remark: string | null) =>
  q("select public.rpc_decide_emi_red($1,$2,$3) r", [id, d, remark]).then(
    (r) => r.rows[0].r as { id: string; decision: string; replayed: boolean },
  );

describe("Red approval (FR-EMI-004/006/007) — stops at 'approved'; cancellation / refund belong to 3D", () => {
  it("the Super Admin approves with a remark: decision, user, time and remark are recorded and audited", async () => {
    const id = await makeRed();
    expect(
      await asSA(async (q) => decide(q, id, "approved", "  Reviewed: cleared for release  "), {
        commit: true,
      }),
    ).toEqual({ id, decision: "approved", replayed: false });
    expect(
      await one(
        "select decision, decided_by, decided_at is not null as at, remark from emi_red_approvals",
      ),
    ).toEqual({
      decision: "approved",
      decided_by: ids["Super Admin"],
      at: true,
      remark: "Reviewed: cleared for release",
    });
    const [a] = await audit("emi_red_approvals.updated");
    expect(a.before).toMatchObject({ decision: "pending" });
    expect(a.after).toMatchObject({
      decision: "approved",
      remark: "Reviewed: cleared for release",
    });
  });
  it("rejection records the remark and the booking / plot stay with the customer", async () => {
    const id = await makeRed();
    await asSA(async (q) => decide(q, id, "rejected", "Customer promised to pay"), {
      commit: true,
    });
    expect(await one("select decision, remark from emi_red_approvals")).toEqual({
      decision: "rejected",
      remark: "Customer promised to pay",
    });
    expect((await one("select status from bookings where id = $1", [emiBooking])).status).toBe(
      "booked",
    );
    expect(
      (
        await one(
          "select status from plots where id = (select plot_id from bookings where id = $1)",
          [emiBooking],
        )
      ).status,
    ).toBe("booked");
  });
  it("APPROVAL DOES NOT CANCEL, RELEASE, REFUND or CHANGE ANYTHING ELSE (3D boundary)", async () => {
    const id = await makeRed();
    const snap = async () =>
      JSON.stringify([
        (await db.query("select b::text from bookings b order by id")).rows,
        (await db.query("select p::text from plots p order by id")).rows,
        (await db.query("select p::text from payments p")).rows,
        (await db.query("select l::text from ledger_entries l")).rows,
        (await db.query("select i::text from emi_instalments i order by seq")).rows,
      ]);
    const before = await snap();
    await asSA(async (q) => decide(q, id, "approved", "ok"), { commit: true });
    expect(await snap()).toBe(before);
    expect(
      (
        await db.query(
          "select tablename from pg_tables where schemaname = 'public' and tablename ~ 'refund'",
        )
      ).rows,
    ).toEqual([{ tablename: "refund_payments" }]); // approving a Red request never touches it: it is empty and only the 3D-D function writes it
    expect((await db.query("select count(*)::int n from refund_payments")).rows[0]).toEqual({
      n: 0,
    });
  });
  it("a remark is required for both decisions; the decision must be approved or rejected", async () => {
    const id = await makeRed();
    for (const remark of [null, "", "   ", "x".repeat(501)])
      await expectDbError(
        asSA((q) => decide(q, id, "approved", remark)),
        /remark of 1 to 500/i,
      );
    await expectDbError(
      asSA((q) => decide(q, id, "rejected", "")),
      /remark of 1 to 500/i,
    );
    for (const d of ["pending", "maybe", ""])
      await expectDbError(
        asSA((q) => decide(q, id, d, "r")),
        /approved or rejected/i,
      );
    await expectDbError(
      asSA((q) => decide(q, "00000000-0000-4000-8000-000000000000", "approved", "r")),
      /not found/i,
    );
    expect((await one("select decision from emi_red_approvals")).decision).toBe("pending");
  });
  it("a repeated decision is idempotent; the opposite decision is refused; a decided request never changes", async () => {
    const id = await makeRed();
    await asSA(async (q) => decide(q, id, "approved", "first"), { commit: true });
    expect(await asSA(async (q) => decide(q, id, "approved", "again"), { commit: true })).toEqual({
      id,
      decision: "approved",
      replayed: true,
    });
    await expectDbError(
      asSA((q) => decide(q, id, "rejected", "no")),
      /already decided \(approved\)/i,
    );
    expect((await one("select remark from emi_red_approvals")).remark).toBe("first");
    expect((await audit("emi_red_approvals.updated")).length).toBe(1);
    for (const sql of [
      "update emi_red_approvals set remark = 'x'",
      "update emi_red_approvals set decision = 'rejected'",
      "delete from emi_red_approvals",
      "truncate emi_red_approvals",
    ])
      await expectDbError(
        db.query(sql),
        /cannot be changed|cannot be removed|cannot be changed or removed|only a decision|cannot truncate a table referenced/i,
      );
  });
  it("only the emi_red.approve action may decide: Accounts / Management / Sales Admin can SEE the case but not decide it", async () => {
    const id = await makeRed();
    for (const r of ["Accounts", "Management", "Sales Admin"] as const) {
      expect(
        (await asUser(db, ids[r], (q) => q("select id from emi_red_approvals"))).rows.length,
        r,
      ).toBe(1);
      await expectDbError(
        asUser(db, ids[r], (q) => decide(q, id, "approved", "x")),
        /not allowed to decide Red EMI cases/i,
      );
    }
    for (const r of ["Property Advisor", "Investor", "Customer"] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => decide(q, id, "approved", "x")),
        /not allowed to decide Red EMI cases/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) => decide(q, id, "approved", "x")),
      /permission denied/i,
    );
    expect((await one("select decision from emi_red_approvals")).decision).toBe("pending");
  });
  it("granting the special action to a role (a Super Admin decision) lets that role decide — nothing is hard-coded", async () => {
    const id = await makeRed();
    await db.query(
      "insert into role_action_grants (role_id, action_key) select id, 'emi_red.approve' from roles where name = 'Accounts'",
    );
    expect(
      (await asAcc(async (q) => decide(q, id, "approved", "ok"), { commit: true })).decision,
    ).toBe("approved");
  });
});

describe("RLS, privileges and immutability", () => {
  it("anon has no access to any EMI table, view or function", async () => {
    for (const t of [
      "emi_instalments",
      "emi_allocations",
      "emi_status_history",
      "emi_check_runs",
      "emi_red_approvals",
      "emi_instalment_state",
      "booking_emi_health",
    ])
      await expectDbError(
        withRole(db, "anon", null, (q) => q(`select * from ${t}`)),
        /permission denied/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) =>
        decide(q, "00000000-0000-4000-8000-000000000000", "approved", "x"),
      ),
      /permission denied/i,
    );
  });
  it("end users — even the Super Admin — have NO direct write privilege on any EMI table", async () => {
    await asAcc(async (q) => sched(q, mk([-10, 10])), { commit: true });
    const [i1] = await instIds();
    const stmts = [
      `insert into emi_instalments (booking_id, customer_id, seq, due_date, amount, created_by) values ('${otherEmiBooking}','${cust}',1,'2031-01-01',5,'${ids["Accounts"]}')`,
      `update emi_instalments set amount = 1 where id = '${i1}'`,
      `delete from emi_instalments`,
      `insert into emi_allocations (payment_id, instalment_id, booking_id, customer_id, amount) values (gen_random_uuid(),'${i1}','${emiBooking}','${cust}',1)`,
      "update emi_allocations set amount = 1",
      "delete from emi_allocations",
      `insert into emi_status_history (booking_id, as_of, colour, missed_run, missed_total) values ('${emiBooking}','${today}','red',3,3)`,
      "delete from emi_status_history",
      `insert into emi_check_runs (run_date, bookings_evaluated, transitions, red_requests) values ('${today}',0,0,0)`,
      `insert into emi_red_approvals (booking_id, customer_id, requested_for_date) values ('${emiBooking}','${cust}','${today}')`,
      "update emi_red_approvals set decision = 'approved'",
      "delete from emi_red_approvals",
    ];
    for (const role of ["Super Admin", "Accounts"] as const)
      for (const sql of stmts)
        await expectDbError(
          asUser(db, ids[role], (q) => q(sql)),
          /permission denied/i,
        );
  });
  it("every EMI history table is append-only for every writer, including the owner", async () => {
    await asAcc(async (q) => sched(q, mk([-20, 10], [-10, 10])), { commit: true });
    const [i1] = await instIds();
    await asAcc(async (q) => pay(q, { amount: 4, inst: i1 }), { commit: true });
    await svc((q) => runJob(q, today), { commit: true });
    for (const sql of [
      "update emi_instalments set amount = 1",
      "delete from emi_instalments",
      "truncate emi_instalments",
      "update emi_allocations set amount = 1",
      "delete from emi_allocations",
      "truncate emi_allocations",
      "update emi_status_history set colour = 'green'",
      "delete from emi_status_history",
      "truncate emi_status_history",
      "update emi_check_runs set transitions = 9",
      "delete from emi_check_runs",
      "truncate emi_check_runs",
    ])
      await expectDbError(db.query(sql), /cannot be changed or removed|foreign key/i);
    expect(await count("emi_instalments")).toBe(2);
    expect(await count("emi_allocations")).toBe(1);
  });
  it("visibility: Super Admin / Accounts / Management / Sales Admin see all; the Customer sees ONLY their own customer's EMI; Advisor / Investor none", async () => {
    await asAcc(async (q) => sched(q, mk([-20, 10]), { booking: emiBooking }), {
      commit: true,
    });
    await asAcc(
      async (q) => sched(q, mk([-20, 10]), { booking: loginBooking, customer: custOfLogin }),
      { commit: true },
    );
    const seen = async (role: string) => ({
      i: (
        await asUser(db, ids[role], (q) =>
          q("select booking_id from emi_instalments order by booking_id"),
        )
      ).rows.length,
      s: (await asUser(db, ids[role], (q) => q("select booking_id from emi_instalment_state"))).rows
        .length,
      h: (await asUser(db, ids[role], (q) => q("select booking_id from booking_emi_health"))).rows
        .length,
    });
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect(await seen(r), r).toEqual({ i: 2, s: 2, h: 2 });
    expect(await seen("Customer")).toEqual({ i: 1, s: 1, h: 1 });
    expect(
      (await asUser(db, ids["Customer"], (q) => q("select customer_id from emi_instalments"))).rows,
    ).toEqual([{ customer_id: custOfLogin }]);
    expect(await seen("Property Advisor")).toEqual({ i: 0, s: 0, h: 0 }); // own scope cannot be resolved without associates: fails closed
    expect(await seen("Investor")).toEqual({ i: 0, s: 0, h: 0 });
  });
  it("a self_downline scope or a revoked view fails closed", async () => {
    await asAcc(async (q) => sched(q, mk([-20, 10])), { commit: true });
    await db.query(
      "update role_permissions set data_scope = 'self_downline' where role_id = (select id from roles where name = 'Management') and module_key = 'emi'",
    );
    expect(
      (await asUser(db, ids["Management"], (q) => q("select id from emi_instalments"))).rows,
    ).toEqual([]);
    await db.query(
      "update role_permissions set can_view = false where role_id = (select id from roles where name = 'Sales Admin') and module_key = 'emi'",
    );
    expect(
      (await asUser(db, ids["Sales Admin"], (q) => q("select id from emi_instalment_state"))).rows,
    ).toEqual([]);
  });
  it("releases the emi permission module and leaves every existing grant unchanged", async () => {
    expect((await one("select released from permission_modules where key = 'emi'")).released).toBe(
      true,
    );
    expect(
      (
        await db.query(
          "select r.name, rp.can_view::int v, rp.can_add::int a, rp.can_edit::int e, rp.can_delete::int d, rp.data_scope s from role_permissions rp join roles r on r.id = rp.role_id where rp.module_key = 'emi' order by r.name",
        )
      ).rows,
    ).toEqual([
      { name: "Accounts", v: 1, a: 1, e: 1, d: 1, s: "all" },
      { name: "Customer", v: 1, a: 0, e: 0, d: 0, s: "own" },
      { name: "Management", v: 1, a: 0, e: 0, d: 0, s: "all" },
      { name: "Property Advisor", v: 1, a: 0, e: 0, d: 0, s: "own" },
      { name: "Sales Admin", v: 1, a: 0, e: 0, d: 0, s: "all" },
    ]);
  });
});

describe("existing 3A / 3B data is never touched", () => {
  it("an existing booking with payments and receipts gains no schedule, allocation or history by itself", async () => {
    await asAcc(async (q) => pay(q, { amount: 55 }), { commit: true });
    const before = JSON.stringify([
      (await db.query("select p::text from payments p")).rows,
      (await db.query("select l::text from ledger_entries l")).rows,
      (await db.query("select r::text from receipts r")).rows,
    ]);
    await svc((q) => runJob(q, today), { commit: true }); // the daily check over a database with NO schedules
    expect(await svc((q) => runJob(q, today))).toMatchObject({
      already_processed: true,
      bookings_evaluated: 0,
      transitions: 0,
    });
    expect(
      JSON.stringify([
        (await db.query("select p::text from payments p")).rows,
        (await db.query("select l::text from ledger_entries l")).rows,
        (await db.query("select r::text from receipts r")).rows,
      ]),
    ).toBe(before);
    for (const t of [
      "emi_instalments",
      "emi_allocations",
      "emi_status_history",
      "emi_red_approvals",
    ])
      expect(await count(t), t).toBe(0);
  });
});
