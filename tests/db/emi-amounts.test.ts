// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3 / Sub-milestone 3F-B — schedule-derived EMI AMOUNTS (`booking_emi_amounts`). Read-only facts about the explicit schedule and explicit
 * allocations, using the EXISTING 3C overdue semantics (no second status model). NOT an outstanding balance (CD-2), no price, no penalty
 * (CD-9). PGlite + shim; one connection.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let cust: string;
let custOfLogin: string;
let mType: string;
let mMode: string;
let projId: string;
let plotSeq = 0;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
/** India calendar date, computed without the database (single connection). */
const day = (o: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + o * 86_400_000),
  );
const asAcc = <T>(fn: (q: Q) => Promise<T>) =>
  asUser(db, ids["Accounts"], fn as never, { commit: true }) as Promise<T>;
const asSales = <T>(fn: (q: Q) => Promise<T>) =>
  asUser(db, ids["Sales Admin"], fn as never, { commit: true }) as Promise<T>;
const asRole = <T>(role: string, fn: (q: Q) => Promise<T>) =>
  asUser(db, ids[role], fn as never) as Promise<T>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const all = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows as Record<string, unknown>[];

/** A confirmed EMI booking for `customer` with an explicit schedule [dueOffsetDays, amount][] ; returns booking id + instalment ids by seq. */
async function booking(plan: [number, number | string][], customer = cust) {
  const plot = (
    await db.query<{ id: string }>(
      "insert into plots (project_id, plot_no) values ($1,$2) returning id",
      [projId, `P${++plotSeq}`],
    )
  ).rows[0].id;
  const id = await asSales((q) =>
    q("select public.rpc_reserve_plot($1,$2) id", [plot, customer]).then(
      (r) => r.rows[0].id as string,
    ),
  );
  await asSales((q) => q("select public.rpc_confirm_booking($1, 2500, 0, 'emi')", [id]));
  if (plan.length)
    await asAcc((q) =>
      q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
        id,
        customer,
        JSON.stringify(plan.map(([o, a], i) => ({ seq: i + 1, dueDate: day(o), amount: a }))),
      ]),
    );
  const inst = (
    await all("select id from emi_instalments where booking_id = $1 order by seq", [id])
  ).map((r) => r.id as string);
  return { id, inst };
}
const pay = (b: string, amount: number | string, instalment: string | null, customer = cust) =>
  asAcc((q) =>
    q("select public.rpc_record_payment($1,$2,$3,$4,$5,'T',$6,$7,$8)", [
      b,
      customer,
      amount,
      mType,
      mMode,
      day(0),
      randomUUID(),
      instalment,
    ]),
  );
type Amt = {
  instalment_count: number;
  scheduled_total: string;
  paid_amount: string;
  unpaid_amount: string;
  overdue_amount: string;
  overdue_count: number;
  next_due_date: string | null;
};
const amt = async (b: string) =>
  (await one(
    "select instalment_count, scheduled_total::text, paid_amount::text, unpaid_amount::text, overdue_amount::text, overdue_count, next_due_date::text from booking_emi_amounts where booking_id = $1",
    [b],
  )) as Amt;
const states = async (b: string) =>
  (await all(
    "select seq, status, remaining_amount::text r from emi_instalment_state where booking_id = $1 order by seq",
    [b],
  )) as { seq: number; status: string; r: string }[];
const colour = async (b: string) =>
  (await one("select colour from booking_emi_health where booking_id = $1", [b])).colour as
    string | null;

beforeEach(async () => {
  db = await freshDb();
  plotSeq = 0;
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  projId = (
    await db.query<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")
  ).rows[0].id;
  const src = (
    await db.query<{ id: string }>(
      "select id from master_items where master_type = 'customer_source' limit 1",
    )
  ).rows[0].id;
  cust = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id) values ('Asha Verma', $1) returning id",
      [src],
    )
  ).rows[0].id;
  custOfLogin = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id, user_id) values ('Cara Customer', $1, $2) returning id",
      [src, ids["Customer"]],
    )
  ).rows[0].id;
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

describe("definition: facts about the schedule and its explicit allocations", () => {
  it("a fully UNPAID, all-future schedule: scheduled = unpaid, paid 0, overdue 0, next due = the earliest instalment", async () => {
    const b = await booking([
      [30, "100.10"],
      [60, "200.20"],
    ]);
    expect(await amt(b.id)).toEqual({
      instalment_count: 2,
      scheduled_total: "300.30",
      paid_amount: "0.00",
      unpaid_amount: "300.30",
      overdue_amount: "0.00",
      overdue_count: 0,
      next_due_date: day(30),
    });
  });
  it("a PARTIAL payment reduces unpaid and raises paid exactly; the instalment stays in 'next due'", async () => {
    const b = await booking([
      [30, "100.10"],
      [60, "200.20"],
    ]);
    await pay(b.id, "40.04", b.inst[0]);
    expect(await amt(b.id)).toMatchObject({
      scheduled_total: "300.30",
      paid_amount: "40.04",
      unpaid_amount: "260.26",
      overdue_amount: "0.00",
      next_due_date: day(30),
    });
  });
  it("a fully PAID instalment leaves 'next due' and the unpaid total", async () => {
    const b = await booking([
      [30, "100.10"],
      [60, "200.20"],
    ]);
    await pay(b.id, "100.10", b.inst[0]);
    expect(await amt(b.id)).toMatchObject({
      paid_amount: "100.10",
      unpaid_amount: "200.20",
      overdue_amount: "0.00",
      overdue_count: 0,
      next_due_date: day(60),
    });
    await pay(b.id, "200.20", b.inst[1]);
    expect(await amt(b.id)).toMatchObject({
      paid_amount: "300.30",
      unpaid_amount: "0.00",
      overdue_amount: "0.00",
      next_due_date: null,
    });
  });
  it("a FUTURE instalment is never overdue", async () => {
    const b = await booking([
      [1, 10],
      [400, 20],
    ]);
    expect(await amt(b.id)).toMatchObject({
      overdue_amount: "0.00",
      overdue_count: 0,
      unpaid_amount: "30.00",
    });
  });
  it("DUE TODAY is not overdue (3C: missed only AFTER the due date), counts as unpaid, and is the next due date", async () => {
    const b = await booking([
      [0, "50.50"],
      [30, 10],
    ]);
    expect(await amt(b.id)).toMatchObject({
      overdue_amount: "0.00",
      overdue_count: 0,
      unpaid_amount: "60.50",
      next_due_date: day(0),
    });
    expect((await states(b.id)).map((s) => s.status)).toEqual(["pending", "pending"]); // the existing model agrees: not 'overdue'
  });
  it("an OVERDUE instalment (due yesterday) is overdue, and is not the 'next due' date", async () => {
    const b = await booking([
      [-1, "70.70"],
      [5, 30],
    ]);
    expect(await amt(b.id)).toMatchObject({
      overdue_amount: "70.70",
      overdue_count: 1,
      unpaid_amount: "100.70",
      next_due_date: day(5),
    });
    expect((await states(b.id)).map((s) => s.status)).toEqual(["overdue", "pending"]);
  });
  it("a PARTLY paid overdue instalment contributes only its unpaid part and stays counted; fully paid late it drops out", async () => {
    const b = await booking([
      [-1, "70.70"],
      [5, 30],
    ]);
    await pay(b.id, "20.20", b.inst[0]);
    expect(await amt(b.id)).toMatchObject({
      overdue_amount: "50.50",
      overdue_count: 1,
      paid_amount: "20.20",
    });
    await pay(b.id, "50.50", b.inst[0]);
    expect(await amt(b.id)).toMatchObject({
      overdue_amount: "0.00",
      overdue_count: 0,
      paid_amount: "70.70",
      next_due_date: day(5),
    });
  });
  it("MULTIPLE instalments: exact scheduled / paid / unpaid / overdue / count / next due", async () => {
    const b = await booking([
      [-40, 100],
      [-30, "200.50"],
      [-20, "300.25"],
      [30, 250],
    ]);
    await pay(b.id, "50.25", b.inst[1]);
    expect(await amt(b.id)).toEqual({
      instalment_count: 4,
      scheduled_total: "850.75",
      paid_amount: "50.25",
      unpaid_amount: "800.50",
      overdue_amount: "550.50",
      overdue_count: 3,
      next_due_date: day(30),
    });
  });
  it("EXACT decimals: no float drift (0.10 + 0.20 = 0.30; 1 paise; the NUMERIC(14,2) maximum)", async () => {
    const a = await booking([
      [10, "0.10"],
      [20, "0.20"],
    ]);
    expect(await amt(a.id)).toMatchObject({ scheduled_total: "0.30", unpaid_amount: "0.30" });
    const b = await booking([
      [-1, "0.01"],
      [10, "99999999999.98"],
    ]);
    expect(await amt(b.id)).toMatchObject({
      scheduled_total: "99999999999.99",
      overdue_amount: "0.01",
      unpaid_amount: "99999999999.99",
    });
  });
  it("each field equals the raw facts (schedule rows and allocation rows) computed independently", async () => {
    const b = await booking([
      [-30, "120.40"],
      [-5, "80.30"],
      [15, "60.15"],
    ]);
    await pay(b.id, "100.10", b.inst[0]);
    await pay(b.id, "10", b.inst[2]);
    const raw = await one(
      `select sum(i.amount)::text s, coalesce(sum(a.amount),0)::text p, (sum(i.amount) - coalesce(sum(a.amount),0))::text u
       from emi_instalments i left join emi_allocations a on a.instalment_id = i.id where i.booking_id = $1`,
      [b.id],
    );
    const v = await amt(b.id);
    expect({ s: v.scheduled_total, p: v.paid_amount, u: v.unpaid_amount }).toEqual(raw);
    // overdue recomputed from the raw tables with the 3C rule: due_date < today(IST) and not fully paid
    const od = await one(
      `select coalesce(sum(i.amount - coalesce(a.paid,0)),0)::text amt, count(*)::int n
       from emi_instalments i left join (select instalment_id, sum(amount) paid from emi_allocations group by 1) a on a.instalment_id = i.id
       where i.booking_id = $1 and i.due_date < $2::date and coalesce(a.paid,0) < i.amount`,
      [b.id, day(0)],
    );
    expect({ amt: v.overdue_amount, n: v.overdue_count }).toEqual(od);
  });
});

describe("existing 3C behaviour is unchanged; no second model, no allocation shortcut, no penalty", () => {
  it("per-instalment status and the Green/Orange/Yellow/Red colour are exactly the 3C results, and overdue_amount equals the remaining of the instalments the 3C state calls 'overdue'", async () => {
    const g = await booking([[10, 5]]);
    expect(await colour(g.id)).toBe("green");
    const e = await booking([
      [-1, "70.70"],
      [5, 30],
    ]);
    expect(await colour(e.id)).toBe("orange");
    const r = await booking([
      [-40, 100],
      [-30, "200.50"],
      [-20, "300.25"],
      [30, 250],
    ]);
    expect(await colour(r.id)).toBe("red");
    expect((await states(r.id)).map((s) => s.status)).toEqual([
      "overdue",
      "overdue",
      "overdue",
      "pending",
    ]);
    const od = await one(
      "select coalesce(sum(remaining_amount),0)::text t, count(*)::int n from emi_instalment_state where booking_id = $1 and status = 'overdue'",
      [r.id],
    );
    expect({ t: (await amt(r.id)).overdue_amount, n: (await amt(r.id)).overdue_count }).toEqual({
      t: od.t,
      n: od.n,
    });
    // a gap pattern keeps the 3C "needs a rule" (NULL) colour: unchanged by the new view
    await pay(
      r.id,
      "300.25",
      (await all("select id from emi_instalments where booking_id = $1 and seq = 3", [r.id]))[0]
        .id as string,
    );
    expect(await colour(r.id)).toBeNull();
    expect((await amt(r.id)).overdue_amount).toBe("300.50");
  });
  it("EXPLICIT allocation only: a booking-level payment (no instalment) does NOT reduce unpaid or raise paid", async () => {
    const b = await booking([
      [-1, 100],
      [30, 100],
    ]);
    await pay(b.id, 500, null);
    expect(await amt(b.id)).toMatchObject({
      paid_amount: "0.00",
      unpaid_amount: "200.00",
      overdue_amount: "100.00",
    });
  });
  it("NO FIFO: paying a later instalment leaves earlier overdue instalments untouched", async () => {
    const b = await booking([
      [-30, 100],
      [-20, 100],
      [30, 100],
    ]);
    await pay(b.id, 100, b.inst[2]);
    expect(await amt(b.id)).toMatchObject({
      paid_amount: "100.00",
      overdue_amount: "200.00",
      overdue_count: 2,
      unpaid_amount: "200.00",
      next_due_date: null,
    });
    expect((await states(b.id)).map((s) => s.r)).toEqual(["100.00", "100.00", "0.00"]);
  });
  it("NO PENALTY / interest: a very old overdue instalment contributes exactly its unpaid amount, however late", async () => {
    const b = await booking([[-400, "100.00"]]);
    expect(await amt(b.id)).toMatchObject({
      overdue_amount: "100.00",
      unpaid_amount: "100.00",
      scheduled_total: "100.00",
    });
  });
  it("totals are computed live from the facts, never stored: they change the moment an allocation is made, and the view has no stored copy", async () => {
    const b = await booking([[20, 100]]);
    const before = await amt(b.id);
    await pay(b.id, 40, b.inst[0]);
    const after = await amt(b.id);
    expect(before.paid_amount).toBe("0.00");
    expect(after.paid_amount).toBe("40.00");
    expect(
      (await one("select relkind from pg_class where relname = 'booking_emi_amounts'")).relkind,
    ).toBe("v");
    expect(
      await all(
        "select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = 'booking_emi_amounts'",
      ),
    ).toEqual([]);
    expect(
      await all(
        "select 1 from information_schema.columns where table_name in ('emi_instalments','emi_allocations','bookings') and column_name ~* 'scheduled_total|overdue|unpaid|next_due'",
      ),
    ).toEqual([]);
  });
  it("the view exposes ONLY neutral schedule terms: no outstanding / balance / billed / pending / penalty / price column", async () => {
    const cols = (
      await all(
        "select column_name c from information_schema.columns where table_name = 'booking_emi_amounts' order by ordinal_position",
      )
    ).map((r) => r.c);
    expect(cols).toEqual([
      "booking_id",
      "customer_id",
      "instalment_count",
      "scheduled_total",
      "paid_amount",
      "unpaid_amount",
      "overdue_amount",
      "overdue_count",
      "next_due_date",
      "is_closed",
    ]);
    expect(
      cols.filter((c) =>
        /outstanding|balance|billed|pending|penalt|price|interest/i.test(String(c)),
      ),
    ).toEqual([]);
    const types = await all(
      "select data_type d from information_schema.columns where table_name = 'booking_emi_amounts' and column_name ~ 'total|amount'",
    );
    expect(types.every((t) => t.d === "numeric")).toBe(true);
  });
  it("a booking WITHOUT a schedule has no row (nothing is invented)", async () => {
    const b = await booking([]);
    expect(await all("select 1 from booking_emi_amounts where booking_id = $1", [b.id])).toEqual(
      [],
    );
  });
});

describe("visibility is exactly the existing EMI visibility (nothing broadened)", () => {
  it("Super Admin, Accounts, Management, Sales Admin (EMI view, scope all) see every booking; Advisor, Investor and a Customer WITHOUT own rows see none", async () => {
    await booking([[10, 5]]);
    const seen = async (role: string) =>
      (await asRole(role, (q) => q("select booking_id from booking_emi_amounts"))).rows.length;
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect(await seen(r), r).toBe(1);
    for (const r of ["Property Advisor", "Investor", "Customer"]) expect(await seen(r), r).toBe(0);
  });
  it("a Customer sees ONLY the booking of the customer record linked to their own login", async () => {
    await booking([[10, 5]]);
    const own = await booking([[10, 7]], custOfLogin);
    const rows = (
      await asRole("Customer", (q) =>
        q("select booking_id, scheduled_total::text s from booking_emi_amounts"),
      )
    ).rows;
    expect(rows).toEqual([{ booking_id: own.id, s: "7.00" }]);
  });
  it("the Advisor's undefined 'own customers' and self_downline scopes fail CLOSED (unchanged from 3C)", async () => {
    await booking([[10, 5]]);
    expect(
      (await asRole("Property Advisor", (q) => q("select * from booking_emi_amounts"))).rows,
    ).toEqual([]);
    await db.query(
      "update role_permissions set data_scope = 'self_downline' where module_key = 'emi' and role_id = (select id from roles where name = 'Property Advisor')",
    );
    expect(
      (await asRole("Property Advisor", (q) => q("select * from booking_emi_amounts"))).rows,
    ).toEqual([]);
  });
  it("a revoked EMI view hides the amounts; anon has no access; end users cannot write the view or the tables", async () => {
    await booking([[10, 5]]);
    await db.query(
      "update role_permissions set can_view = false, can_add = false, can_edit = false, can_delete = false where module_key = 'emi' and role_id = (select id from roles where name = 'Management')",
    );
    expect(
      (await asRole("Management", (q) => q("select * from booking_emi_amounts"))).rows,
    ).toEqual([]);
    await expectDbError(
      withRole(db, "anon", null, (q) => q("select * from booking_emi_amounts")),
      /permission denied/,
    );
    await expectDbError(
      withRole(db, "authenticated", ids["Super Admin"], (q) =>
        q("update booking_emi_amounts set paid_amount = 0"),
      ),
      /permission denied|cannot update view|not updatable/i,
    );
    await expectDbError(
      withRole(db, "authenticated", ids["Super Admin"], (q) =>
        q("insert into emi_allocations (payment_id) values (null)"),
      ),
      /permission denied/,
    );
  });
});

describe("the EMI operational due-date filter semantics (bookings with a NOT-fully-paid instalment due in a range)", () => {
  const dueIn = async (from: string | null, to: string | null) =>
    (
      await all(
        "select distinct booking_id from emi_instalment_state where remaining_amount > 0 and ($1::date is null or due_date >= $1::date) and ($2::date is null or due_date <= $2::date)",
        [from, to],
      )
    ).map((r) => r.booking_id as string);
  it("includes a booking whose unpaid instalment is in range (overdue or future), excludes fully paid ones and out-of-range ones, and open bounds work", async () => {
    const a = await booking([
      [-10, 100],
      [40, 100],
    ]); // unpaid overdue (-10) + unpaid future (+40)
    const b = await booking([[5, 100]]);
    await pay(b.id, 100, b.inst[0]); // fully paid in range: must NOT count
    const c = await booking([[200, 100]]);
    expect(await dueIn(day(-15), day(-5))).toEqual([a.id]);
    expect(await dueIn(day(0), day(60))).toEqual([a.id]);
    expect(await dueIn(day(0), day(10))).toEqual([]); // b's instalment is fully paid
    expect((await dueIn(day(100), null)).sort()).toEqual([c.id]);
    expect((await dueIn(null, null)).sort()).toEqual([a.id, c.id].sort());
  });
});
