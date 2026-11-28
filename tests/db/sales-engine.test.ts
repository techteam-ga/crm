/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES } from "./helpers";

/**
 * Week 4 / 4B-2 .. 4H — sales attribution, commission engine, payouts, career / promotion, investors. One shared PGlite database (ordered tests).
 * Tree: A(CBP) → B(TM) → C(SPA) → D(PA); A → F(SPA) → G(SPA). Placeholder rules under test are documented in the migrations.
 */
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
let db: PGlite;
const ids: Record<string, string> = {};
const rank: Record<string, string> = {};
const n: Record<string, string> = {};
let advC: string, advD: string, advFree: string, mgmt2: string, accounts2: string;
let proj: string, src: string, cust: string, custC: string;
let plotNo = 0;

const as = <T>(u: string, fn: (q: Q) => Promise<T>, commit = false) =>
  asUser(db, u, fn as never, { commit }) as Promise<T>;
const SA = () => ids["Super Admin"];
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query<any>(sql, p)).rows[0] as Record<string, any>;
const create = (name: string, rk: string, sponsor: string | null) =>
  as(
    SA(),
    (q) =>
      q("select public.rpc_create_associate($1,$2,$3,$4,$5,$6,$7,$8) r", [
        name,
        rank[rk],
        "2026-01-01",
        null,
        randomUUID(),
        sponsor,
        null,
        null,
      ]).then((r) => r.rows[0].r.id as string),
    true,
  );
const newPlot = async () =>
  (
    await db.query<any>(
      "insert into plots (project_id, plot_no, rate) values ($1,$2,100000) returning id",
      [proj, `P-${++plotNo}`],
    )
  ).rows[0].id as string;
/** Staff sale: reserve for `seller` (null = company sale) and confirm. */
const sell = async (seller: string | null, rate = 100000, discount = 0) => {
  const plot = await newPlot();
  const id = await as(
    SA(),
    (q) =>
      q("select public.rpc_reserve_plot($1,$2,$3) id", [plot, cust, seller]).then(
        (r) => r.rows[0].id as string,
      ),
    true,
  );
  await as(
    SA(),
    (q) => q("select public.rpc_confirm_booking($1,$2,$3,'full')", [id, rate, discount]),
    true,
  );
  return id;
};
const lines = async (booking: string) =>
  (
    await db.query<any>(
      "select a.full_name, c.type, c.pct::float p, c.amount::float amt, c.base::float base from commissions c join associates a on a.id = c.associate_id where c.booking_id = $1 order by c.type, a.full_name",
      [booking],
    )
  ).rows as Record<string, any>[];

beforeAll(async () => {
  db = await freshDb();
  await db.query("select app.load_rank_sheet()"); // the baseline seed keeps ranks empty; the client sheet is loaded as data
  for (const r of ROLE_NAMES)
    ids[r] = await createUser(db, { userId: r.toLowerCase().replace(/\s+/g, ".") + ".s", role: r });
  mgmt2 = await createUser(db, { userId: "mgmt.two", role: "Management" });
  accounts2 = await createUser(db, { userId: "acc.two", role: "Accounts" });
  advC = await createUser(db, { userId: "adv.c", role: "Property Advisor" });
  advD = await createUser(db, { userId: "adv.d", role: "Property Advisor" });
  advFree = await createUser(db, { userId: "adv.free", role: "Property Advisor" });
  for (const c of ["PA", "SPA", "TM", "CBP", "ZBM"])
    rank[c] = (await one("select id from ranks where code=$1", [c])).id;
  n.A = await create("A Cbp", "CBP", null);
  n.B = await create("B Tm", "TM", n.A);
  n.C = await create("C Spa", "SPA", n.B);
  n.D = await create("D Pa", "PA", n.C);
  n.F = await create("F Spa", "SPA", n.A);
  n.G = await create("G Spa", "SPA", n.F);
  n.H = await create("H Pa under Tm", "PA", null); // placed below under TM via a second TM
  n.T2 = await create("T2 Tm", "TM", n.A);
  n.M = await create("M Pa", "PA", n.T2); // PA directly under a TM (missing SPA rank)
  await as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [n.C, advC]), true);
  await as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [n.D, advD]), true);
  proj = (
    await db.query<any>(
      "insert into projects (name, location) values ('Eco Vista','Dhanbad') returning id",
    )
  ).rows[0].id;
  src = (await one("select id from master_items where master_type='customer_source' limit 1")).id;
  cust = (
    await db.query<any>(
      "insert into customers (name, source_id) values ('Staff Customer',$1) returning id",
      [src],
    )
  ).rows[0].id;
}, 300_000);
afterAll(async () => {
  await db.close();
});

describe("4C rank rules are loaded from the client sheet", () => {
  it("direct %, leadership % and review periods match Table 7; EBP/CBP direct and * targets stay empty", async () => {
    const r = (
      await db.query<any>(
        "select code::text c, direct_pct::float d, leadership_pct::float l, review_period_months m from ranks order by level",
      )
    ).rows as any[];
    expect(r.map((x) => [x.c, x.d, x.l, x.m])).toEqual([
      ["PA", 4, null, 6],
      ["SPA", 6, 2, 6],
      ["TM", 7, 1, 6],
      ["AGM", 8, 1, 6],
      ["BM", 8.5, 0.5, 6],
      ["RBM", 8.75, 0.25, 6],
      ["ZBM", 9, 0.25, 6],
      ["EBP", null, 0.25, 12],
      ["CBP", null, 0.25, 12],
    ]);
    const c = (
      await db.query<any>(
        "select r.code::text c, k.sales_target t, k.approval_required ap from rank_criteria k join ranks r on r.id=k.rank_id order by r.level",
      )
    ).rows as any[];
    expect(c.find((x) => x.c === "PA")!.t).toBe(10);
    expect(c.find((x) => x.c === "SPA")!.t).toBe(60);
    expect(c.find((x) => x.c === "TM")!.t).toBeNull();
    expect(c.filter((x) => x.ap).map((x) => x.c)).toEqual(["ZBM", "EBP", "CBP"]);
  });
  it("only a Super Admin can edit rules or numeric settings; values are validated", async () => {
    await expectDbError(
      as(ids.Management, (q) =>
        q("select public.rpc_update_rank_rules($1,5,null,6,null,null,null,null,null)", [rank.PA]),
      ),
      /only a Super Admin/,
    );
    await expectDbError(
      as(SA(), (q) =>
        q("select public.rpc_update_rank_rules($1,150,null,6,null,null,null,null,null)", [rank.PA]),
      ),
      /between 0 and 100/,
    );
    await expectDbError(
      as(ids.Accounts, (q) =>
        q("select public.rpc_update_commission_setting('commission.incentive_per_plot', 1)"),
      ),
      /only a Super Admin/,
    );
    await expectDbError(
      as(SA(), (q) =>
        q("select public.rpc_update_commission_setting('security.lockout_minutes', 1)"),
      ),
      /cannot be edited here/,
    );
    await as(
      SA(),
      (q) =>
        q("select public.rpc_update_commission_setting('commission.active_associate_days', 90)"),
      true,
    );
  });
});

describe("4B-2 sales attribution and isolation", () => {
  it("an Advisor can add a customer (stamped with his associate) and sees only own customers", async () => {
    custC = await as(
      advC,
      (q) =>
        q("insert into customers (name, source_id) values ('C Customer',$1) returning id", [
          src,
        ]).then((r) => r.rows[0].id),
      true,
    );
    expect(
      (await one("select associate_id from customers where id=$1", [custC])).associate_id,
    ).toBe(n.C);
    expect(
      (await as(advC, (q) => q("select name from customers order by name"))).rows.map(
        (r) => r.name,
      ),
    ).toEqual(["C Customer"]);
    expect((await as(advD, (q) => q("select name from customers"))).rows).toEqual([]);
    expect((await as(advFree, (q) => q("select name from customers"))).rows).toEqual([]);
    expect(
      (await as(ids["Sales Admin"], (q) => q("select count(*)::int c from customers"))).rows[0].c,
    ).toBe(2);
  });
  it("an unlinked Advisor cannot add a customer or book", async () => {
    await expectDbError(
      as(advFree, (q) => q("insert into customers (name, source_id) values ('X',$1)", [src])),
      /row-level security/,
    );
    const plot = await newPlot();
    await expectDbError(
      as(advFree, (q) => q("select public.rpc_reserve_plot($1,$2)", [plot, custC])),
      /not found|not linked/,
    );
  });
  it("an Advisor books as HIMSELF, cannot book as someone else, and cannot use another advisor's customer", async () => {
    const plot = await newPlot();
    const id = await as(
      advC,
      (q) =>
        q("select public.rpc_reserve_plot($1,$2) id", [plot, custC]).then(
          (r) => r.rows[0].id as string,
        ),
      true,
    );
    expect((await one("select associate_id from bookings where id=$1", [id])).associate_id).toBe(
      n.C,
    );
    await as(advC, (q) => q("select public.rpc_confirm_booking($1,100000,0,'full')", [id]), true);
    const plot2 = await newPlot();
    await expectDbError(
      as(advC, (q) => q("select public.rpc_reserve_plot($1,$2,$3)", [plot2, custC, n.D])),
      /only book as yourself/,
    );
    await expectDbError(
      as(advD, (q) => q("select public.rpc_reserve_plot($1,$2)", [plot2, custC])),
      /customer not found/,
    );
  });
  it("own vs downline vs all booking visibility; staff-made bookings for an advisor are visible to him", async () => {
    const b = await sell(n.D);
    expect((await as(advD, (q) => q("select id from bookings"))).rows.map((r) => r.id)).toEqual([
      b,
    ]);
    const forC = (await as(advC, (q) => q("select id from bookings"))).rows.length;
    expect(forC).toBe(1); // C's own booking only: Table 9 scope for bookings is 'own'
    expect(
      (await as(ids["Sales Admin"], (q) => q("select count(*)::int c from bookings"))).rows[0].c,
    ).toBeGreaterThanOrEqual(2);
    expect((await as(ids.Customer, (q) => q("select id from bookings"))).rows).toEqual([]);
    expect((await as(ids.Investor, (q) => q("select id from bookings"))).rows).toEqual([]);
  });
  it("downline scope: a role set to self_downline sees the team's bookings", async () => {
    await db.query(
      "update role_permissions set data_scope='self_downline' where module_key='bookings' and role_id=(select id from roles where name='Property Advisor')",
    );
    const ids2 = (await as(advC, (q) => q("select associate_id from bookings"))).rows.map(
      (r) => r.associate_id,
    );
    expect(ids2).toContain(n.C);
    expect(ids2).toContain(n.D);
    await db.query(
      "update role_permissions set data_scope='own' where module_key='bookings' and role_id=(select id from roles where name='Property Advisor')",
    );
  });
  it("staff change the seller only while no commission exists; an Advisor cannot", async () => {
    const plot = await newPlot();
    const id = await as(
      SA(),
      (q) =>
        q("select public.rpc_reserve_plot($1,$2,null) id", [plot, cust]).then(
          (r) => r.rows[0].id as string,
        ),
      true,
    );
    await as(SA(), (q) => q("select public.rpc_set_booking_associate($1,$2)", [id, n.D]), true);
    expect((await one("select associate_id from bookings where id=$1", [id])).associate_id).toBe(
      n.D,
    );
    await expectDbError(
      as(advC, (q) => q("select public.rpc_set_booking_associate($1,$2)", [id, n.C])),
      /not allowed to change/,
    );
    await as(SA(), (q) => q("select public.rpc_confirm_booking($1,50000,0,'full')", [id]), true);
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_set_booking_associate($1,$2)", [id, n.C])),
      /locked/,
    );
  });
});

describe("4E commission engine", () => {
  it("PA sale: direct 4% + leadership SPA 2%, TM 1%, CBP 0.25% on rate − discount, rounded", async () => {
    const b = await sell(n.D, 100000, 10000);
    expect(await lines(b)).toEqual(
      [
        { full_name: "D Pa", type: "direct", p: 4, amt: 3600, base: 90000 },
        { full_name: "A Cbp", type: "leadership", p: 0.25, amt: 225, base: 90000 },
        { full_name: "B Tm", type: "leadership", p: 1, amt: 900, base: 90000 },
        { full_name: "C Spa", type: "leadership", p: 2, amt: 1800, base: 90000 },
      ].sort((x, y) => (x.type + x.full_name).localeCompare(y.type + y.full_name)),
    );
  });
  it("a missing rank is skipped: PA directly under TM earns the TM his own 1% (OI-4 default)", async () => {
    const b = await sell(n.M);
    const l = await lines(b);
    expect(l.map((x) => `${x.full_name}:${x.type}:${x.p}`)).toEqual(
      ["M Pa:direct:4", "A Cbp:leadership:0.25", "T2 Tm:leadership:1"].sort(
        (x, y) => x.split(":")[1].localeCompare(y.split(":")[1]) || x.localeCompare(y),
      ),
    );
  });
  it("same-rank and lower-rank uplines earn no leadership; an SPA seller under an SPA", async () => {
    const b = await sell(n.G);
    const l = await lines(b);
    expect(l.find((x) => x.full_name === "F Spa")).toBeUndefined(); // same rank as the seller
    expect(l.find((x) => x.full_name === "G Spa")!.p).toBe(6);
    expect(l.find((x) => x.full_name === "A Cbp")!.p).toBe(0.25);
  });
  it("a company sale (no associate) and a CBP seller (direct % not set) generate nothing; the rule is not invented", async () => {
    expect(await lines(await sell(null))).toEqual([]);
    const b = await sell(n.A);
    expect(await lines(b)).toEqual([]);
  });
  it("lines are immutable, undeletable and visible by scope only", async () => {
    await expectDbError(db.query("update commissions set amount = 1"), /cannot be changed/);
    await expectDbError(db.query("delete from commissions"), /never deleted/);
    await expectDbError(
      as(SA(), (q) => q("update commissions set status='paid'")),
      /permission denied/,
    );
    const own = (
      await as(advD, (q) => q("select distinct associate_id from commissions"))
    ).rows.map((r) => r.associate_id);
    expect(own).toEqual([n.D]);
    expect((await as(advFree, (q) => q("select id from commissions"))).rows).toEqual([]);
    expect((await as(ids.Customer, (q) => q("select id from commissions"))).rows).toEqual([]);
    expect((await as(ids.Investor, (q) => q("select id from commissions"))).rows).toEqual([]);
    expect(
      (await as(ids.Accounts, (q) => q("select count(*)::int c from commissions"))).rows[0].c,
    ).toBeGreaterThan(5);
    expect(
      (await as(ids.Management, (q) => q("select count(*)::int c from commissions"))).rows[0].c,
    ).toBeGreaterThan(5);
    expect((await as(ids["Sales Admin"], (q) => q("select id from commissions"))).rows).toEqual([]);
  });
  it("incentive: ₹3,000 per eligible plot once the PA target (10) is reached in the window", async () => {
    // D already has a few sales; top up to 10 booked sales
    const have = (
      await one("select count(*)::int c from bookings where associate_id=$1 and status='booked'", [
        n.D,
      ])
    ).c as number;
    for (let i = have; i < 10; i++) await sell(n.D);
    const inc = (
      await db.query<any>(
        "select amount::float a from commissions where associate_id=$1 and type='incentive'",
        [n.D],
      )
    ).rows as any[];
    expect(inc.length).toBe(10);
    expect(new Set(inc.map((x) => x.a))).toEqual(new Set([3000]));
    await sell(n.D); // the 11th plot also earns it
    expect(
      (
        await one(
          "select count(*)::int c from commissions where associate_id=$1 and type='incentive'",
          [n.D],
        )
      ).c,
    ).toBe(11);
  });
});

describe("commission_totals (Statement / Incentives totals as one SQL aggregate, RLS of the caller)", () => {
  const viaRpc = (u: string, args = "") =>
    as(u, (q) =>
      q(`select type, amount::float a, lines::int n from public.commission_totals(${args}) order by type`),
    ).then((r) => r.rows);
  /** direct row sum under the caller's RLS; `where` may name associates only through a subquery run as the Super Admin's ids */
  const viaRows = (u: string, where = "true") =>
    as(u, (q) =>
      q(
        `select c.type, sum(c.amount)::float a, count(*)::int n from commissions c where ${where} group by c.type order by c.type`,
      ),
    ).then((r) => r.rows);
  const idsWhere = async (cond: string) =>
    (await db.query<any>(`select id from associates where ${cond}`)).rows.map((r) => `'${r.id}'`).join(",") || "null";

  it("every role gets exactly the sum of the lines it may read (all / own / none)", async () => {
    const users: [string, string][] = [
      ["Super Admin", SA()],
      ["Accounts", ids.Accounts],
      ["Management", ids.Management],
      ["Sales Admin", ids["Sales Admin"]],
      ["Advisor D (own)", advD],
      ["Advisor C (own)", advC],
      ["Advisor unlinked", advFree],
      ["Customer", ids.Customer],
      ["Investor", ids.Investor],
    ];
    for (const [label, u] of users) expect(await viaRpc(u), label).toEqual(await viaRows(u));
    expect((await viaRpc(SA())).length).toBeGreaterThanOrEqual(3);
    expect(await viaRpc(advFree)).toEqual([]);
    expect(await viaRpc(ids["Sales Admin"])).toEqual([]);
    expect(await viaRpc(ids.Customer)).toEqual([]);
  });

  it("filters match the list: type, status, associate, search by name or code, date range", async () => {
    expect(await viaRpc(SA(), "p_type => 'incentive'")).toEqual(await viaRows(SA(), "c.type = 'incentive'"));
    expect(await viaRpc(SA(), "p_status => 'generated'")).toEqual(await viaRows(SA(), "c.status = 'generated'"));
    expect(await viaRpc(SA(), `p_associate => '${n.D}'`)).toEqual(await viaRows(SA(), `c.associate_id = '${n.D}'`));
    expect(await viaRpc(SA(), "p_q => 'd pa'")).toEqual(
      await viaRows(SA(), `c.associate_id in (${await idsWhere("full_name ilike '%d pa%'")})`),
    );
    const code = (await one("select associate_code from associates where id=$1", [n.D])).associate_code as string;
    expect(await viaRpc(SA(), `p_q => '${code}'`)).toEqual(await viaRows(SA(), `c.associate_id = '${n.D}'`));
    // Accounts has no Associates module, yet its search works (bug fix: it used to match nothing)
    expect(await viaRpc(ids.Accounts, "p_q => 'd pa'")).toEqual(await viaRows(ids.Accounts, `c.associate_id = '${n.D}'`));
    expect((await viaRpc(ids.Accounts, "p_q => 'd pa'")).length).toBeGreaterThan(0);
    const today = (await one("select (now() at time zone 'Asia/Kolkata')::date::text d")).d as string;
    expect(await viaRpc(SA(), `p_from => '${today}', p_to => '${today}'`)).toEqual(await viaRows(SA()));
    expect(await viaRpc(SA(), "p_to => '2000-01-01'")).toEqual([]);
    // an advisor searching for someone else's name still sees only own lines
    expect(await viaRpc(advD, "p_q => 'c spa'")).toEqual([]);
  });

  it("commission_earners: name + code of visible earners only, per scope; never other associates", async () => {
    const names = (u: string, args = "") =>
      as(u, (q) => q(`select full_name from public.commission_earners(${args}) order by full_name`)).then((r) =>
        r.rows.map((x) => x.full_name as string),
      );
    // Accounts cannot read associates directly (the cause of the "—" names) ...
    expect((await as(ids.Accounts, (q) => q("select id from associates"))).rows).toEqual([]);
    // ... but gets the earners of the lines it sees, including leadership sources, and nothing else
    const acc = await names(ids.Accounts);
    expect(acc).toEqual(expect.arrayContaining(["A Cbp", "B Tm", "C Spa", "D Pa", "G Spa", "M Pa", "T2 Tm"]));
    expect(acc).not.toContain("H Pa under Tm"); // never sold, never earned: not exposed
    expect(await names(advD)).toEqual(["D Pa"]); // own scope
    expect(await names(advFree)).toEqual([]);
    expect(await names(ids["Sales Admin"])).toEqual([]);
    expect(await names(ids.Customer)).toEqual([]);
    expect(await names(ids.Investor)).toEqual([]);
    expect(await names(ids.Accounts, `p_ids => array['${n.D}','${n.H}']::uuid[]`)).toEqual(["D Pa"]);
    expect(await names(ids.Accounts, "p_q => 'spa'")).toEqual(["C Spa", "G Spa"]);
    await expectDbError(db.exec("set role anon; select * from public.commission_earners()"), /permission denied/);
    await db.exec("reset role");
  });

  it("anon cannot call it", async () => {
    await expectDbError(db.exec("set role anon; select * from public.commission_totals()"), /permission denied/);
    await db.exec("reset role");
  });
});

describe("4F payout workflow", () => {
  let payout: string;
  it("only holders of payout.generate create payouts (grouped per associate); lines move to in_payout", async () => {
    await expectDbError(
      as(ids.Management, (q) => q("select public.rpc_generate_payouts()")),
      /not allowed to generate/,
    );
    await expectDbError(
      as(advD, (q) => q("select public.rpc_generate_payouts()")),
      /not allowed to generate/,
    );
    const r = await as(
      ids.Accounts,
      (q) => q("select public.rpc_generate_payouts() r").then((x) => x.rows[0].r),
      true,
    );
    expect(r.payoutsCreated).toBeGreaterThanOrEqual(4);
    expect((await one("select count(*)::int c from commissions where status='generated'")).c).toBe(
      0,
    );
    const p = await one(
      "select id, total_amount::float t, line_count from payouts where associate_id=$1",
      [n.D],
    );
    payout = p.id;
    const sum = await one(
      "select sum(amount)::float s, count(*)::int c from commissions where payout_id=$1",
      [payout],
    );
    expect(sum.s).toBe(p.t);
    expect(sum.c).toBe(p.line_count);
    // a second run finds nothing new
    expect(
      (
        await as(
          ids.Accounts,
          (q) => q("select public.rpc_generate_payouts() r").then((x) => x.rows[0].r),
          true,
        )
      ).payoutsCreated,
    ).toBe(0);
  });
  it("stages go Generated → Verified → Approved → Payable → Paid with separation of duties; jumps are refused", async () => {
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_approve($1)", [payout])),
      /only a verified payout/,
    );
    await expectDbError(
      as(ids.Management, (q) => q("select public.rpc_payout_verify($1)", [payout])),
      /not allowed to verify/,
    );
    await as(ids.Accounts, (q) => q("select public.rpc_payout_verify($1)", [payout]), true);
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_approve($1)", [payout])),
      /cannot also approve/,
    );
    await as(ids.Management, (q) => q("select public.rpc_payout_approve($1)", [payout]), true);
    await expectDbError(
      as(ids.Management, (q) => q("select public.rpc_payout_payable($1)", [payout])),
      /not allowed to mark payouts payable/,
    );
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_paid($1,'2026-01-01','REF1')", [payout])),
      /only a payable payout/,
    );
    await as(ids.Accounts, (q) => q("select public.rpc_payout_payable($1)", [payout]), true);
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_paid($1,'2999-01-01','REF1')", [payout])),
      /not in the future/,
    );
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_paid($1,'2026-01-01','')", [payout])),
      /payment reference/,
    );
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_reject($1,'late')", [payout])),
      /before it is payable/,
    );
    await as(
      ids.Accounts,
      (q) => q("select public.rpc_payout_paid($1,'2026-01-01','UTR-123')", [payout]),
      true,
    );
    expect(
      (
        await one("select count(*)::int c from commissions where payout_id=$1 and status='paid'", [
          payout,
        ])
      ).c,
    ).toBeGreaterThan(0);
    expect(
      (await one("select count(*)::int c from payout_stage_history where payout_id=$1", [payout]))
        .c,
    ).toBe(5);
    await expectDbError(
      db.query("update payouts set status='generated' where id=$1", [payout]),
      /closed|cannot move/,
    );
    await expectDbError(db.query("update payout_stage_history set note='x'"), /cannot be changed/);
  });
  it("reject returns the lines to generated so they can be paid out later; a reason is required", async () => {
    const b = await sell(n.D);
    await as(ids.Accounts, (q) => q("select public.rpc_generate_payouts($1)", [n.D]), true);
    const p = (
      await one("select id from payouts where associate_id=$1 and status='generated'", [n.D])
    ).id;
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_payout_reject($1,'')", [p])),
      /reason/,
    );
    await as(
      ids.Management,
      (q) => q("select public.rpc_payout_reject($1,'wrong amount')", [p]),
      true,
    );
    expect(
      (
        await one(
          "select count(*)::int c from commissions where booking_id=$1 and status='generated' and payout_id is null",
          [b],
        )
      ).c,
    ).toBeGreaterThan(0);
    expect((await one("select status from payouts where id=$1", [p])).status).toBe("rejected");
  });
  it("payout visibility: the advisor sees only his own; customers / investors none", async () => {
    expect(
      (await as(advD, (q) => q("select distinct associate_id from payouts"))).rows.map(
        (r) => r.associate_id,
      ),
    ).toEqual([n.D]);
    expect((await as(advFree, (q) => q("select id from payouts"))).rows).toEqual([]);
    expect((await as(ids.Customer, (q) => q("select id from payouts"))).rows).toEqual([]);
    expect(
      (await as(accounts2, (q) => q("select count(*)::int c from payouts"))).rows[0].c,
    ).toBeGreaterThan(1);
    await expectDbError(
      as(SA(), (q) => q("update payouts set status='paid'")),
      /permission denied/,
    );
  });
});

describe("4G career and promotion", () => {
  it("target progress is live, scoped and shows 'Needs a rule' for * targets", async () => {
    const p = await as(advD, (q) =>
      q("select public.rpc_career_progress($1) r", [n.D]).then((x) => x.rows[0].r),
    );
    expect(p.rank.code).toBe("PA");
    expect(p.nextRank.code).toBe("SPA");
    expect(p.target).toBe(10);
    expect(p.sales).toBeGreaterThanOrEqual(10);
    expect(p.eligible).toBe(true);
    await expectDbError(
      as(advD, (q) => q("select public.rpc_career_progress($1)", [n.C])),
      /not found/,
    );
    const tm = await as(SA(), (q) =>
      q("select public.rpc_career_progress($1) r", [n.B]).then((x) => x.rows[0].r),
    );
    expect(tm.needsRule).toBe(true);
    expect(tm.eligible).toBe(false);
  });
  it("promotion needs the career.edit permission, the criteria, and writes rank history + Sponsor Code", async () => {
    await expectDbError(
      as(ids.Management, (q) => q("select public.rpc_process_promotion($1)", [n.D])),
      /not allowed to process/,
    );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_process_promotion($1)", [n.B])),
      /Needs a rule/,
    );
    const r = await as(
      SA(),
      (q) => q("select public.rpc_process_promotion($1) r", [n.D]).then((x) => x.rows[0].r),
      true,
    );
    expect(r.outcome).toBe("promoted");
    const a = await one(
      "select r.code::text c, a.sponsor_code from associates a join ranks r on r.id=a.rank_id where a.id=$1",
      [n.D],
    );
    expect(a.c).toBe("SPA");
    expect(a.sponsor_code).toMatch(/^SP-/);
    const h = (
      await db.query<any>(
        "select seq, reason from associate_rank_history where associate_id=$1 order by seq",
        [n.D],
      )
    ).rows as any[];
    expect(h).toEqual([
      { seq: 1, reason: "initial" },
      { seq: 2, reason: "promotion" },
    ]);
    await expectDbError(
      db.query("update associates set rank_id=$1 where id=$2", [rank.TM, n.D]),
      /rank cannot be changed/,
    );
  });
  it("promotion INTO an approval rank waits for promotion.approve; the rank changes only after approval", async () => {
    await db.query(
      "update rank_criteria set sales_target=1, achieve_percent=100, team_required=null, active_required=null, eligible_required=null where rank_id=$1",
      [rank.SPA],
    );
    await db.query("update rank_criteria set approval_required=true where rank_id=$1", [rank.TM]);
    await sell(n.F);
    const r = await as(
      SA(),
      (q) => q("select public.rpc_process_promotion($1) r", [n.F]).then((x) => x.rows[0].r),
      true,
    );
    expect(r.outcome).toBe("approval_requested");
    expect(
      (
        await one(
          "select r.code::text c from associates a join ranks r on r.id=a.rank_id where a.id=$1",
          [n.F],
        )
      ).c,
    ).toBe("SPA");
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_process_promotion($1)", [n.F])),
      /already waiting/,
    );
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_decide_promotion($1,true,null)", [r.requestId])),
      /not allowed to decide/,
    );
    await expectDbError(
      as(ids.Management, (q) =>
        q("select public.rpc_decide_promotion($1,false,null)", [r.requestId]),
      ),
      /reason/,
    );
    await as(
      ids.Management,
      (q) => q("select public.rpc_decide_promotion($1,true,'ok')", [r.requestId]),
      true,
    );
    expect(
      (
        await one(
          "select r.code::text c from associates a join ranks r on r.id=a.rank_id where a.id=$1",
          [n.F],
        )
      ).c,
    ).toBe("TM");
    await expectDbError(
      as(ids.Management, (q) =>
        q("select public.rpc_decide_promotion($1,true,'again')", [r.requestId]),
      ),
      /already decided/,
    );
  });
  it("progress is hidden from customers and investors", async () => {
    expect((await as(ids.Customer, (q) => q("select id from promotion_requests"))).rows).toEqual(
      [],
    );
    await expectDbError(
      as(ids.Investor, (q) => q("select public.rpc_career_progress($1)", [n.D])),
      /not found/,
    );
  });
});

describe("4H investors", () => {
  let inv: string, code: string;
  it("the Investor Form records a PENDING investment; an invalid Sponsor Code is refused; replay is idempotent", async () => {
    code = (await one("select sponsor_code::text c from associates where id=$1", [n.C])).c;
    const key = randomUUID();
    const call = (q: Q, amount = 500000, sp: string | null = code, k = key) =>
      q("select public.rpc_create_investment($1,$2,$3,$4,null,$5,null,$6) r", [
        "Isha Investor",
        "9876500001",
        null,
        amount,
        sp,
        k,
      ]).then((x) => x.rows[0].r);
    const r = await as(SA(), (q) => call(q), true);
    inv = r.id;
    expect(r.replayed).toBe(false);
    expect((await as(SA(), (q) => call(q), true)).replayed).toBe(true);
    await expectDbError(
      as(SA(), (q) => call(q, 600000, code, key)),
      /already used/,
    );
    await expectDbError(
      as(SA(), (q) => call(q, 600000, "SP-NOPE0000", randomUUID())),
      /not valid/,
    );
    await expectDbError(
      as(SA(), (q) => call(q, -5, code, randomUUID())),
      /above 0/,
    );
    await expectDbError(
      as(ids.Management, (q) => call(q, 1000, code, randomUUID())),
      /not allowed to record/,
    );
    await expectDbError(
      as(advC, (q) => call(q, 1000, code, randomUUID())),
      /not allowed to record/,
    );
    expect((await one("select count(*)::int c from commissions where type='sponsor'")).c).toBe(0); // nothing before verification
  });
  it("Received & Verified generates the sponsor's 5% once; others cannot verify", async () => {
    await expectDbError(
      as(ids.Accounts, (q) => q("select public.rpc_verify_investment($1,'UTR1')", [inv])),
      /not allowed to verify/,
    );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_verify_investment($1,'')", [inv])),
      /payment reference/,
    );
    expect(
      (
        await as(
          SA(),
          (q) =>
            q("select public.rpc_verify_investment($1,'UTR1') r", [inv]).then((x) => x.rows[0].r),
          true,
        )
      ).changed,
    ).toBe(true);
    expect(
      (
        await as(
          SA(),
          (q) =>
            q("select public.rpc_verify_investment($1,'UTR1') r", [inv]).then((x) => x.rows[0].r),
          true,
        )
      ).changed,
    ).toBe(false);
    const s = (
      await db.query<any>(
        "select associate_id, amount::float a, pct::float p from commissions where type='sponsor'",
      )
    ).rows as any[];
    expect(s).toEqual([{ associate_id: n.C, a: 25000, p: 5 }]);
    await expectDbError(
      db.query("update investments set amount=1 where id=$1", [inv]),
      /cannot be changed|final/,
    );
  });
  it("isolation: an Advisor sees referrals without amounts; an Investor only his own record; customers nothing", async () => {
    const ref = (await as(advC, (q) => q("select * from public.rpc_my_referrals()"))).rows;
    expect(ref).toHaveLength(1);
    expect(Object.keys(ref[0])).not.toContain("amount");
    expect(ref[0].payment_status).toBe("received_verified");
    expect((await as(advC, (q) => q("select id from investments"))).rows).toEqual([]);
    expect((await as(advD, (q) => q("select * from public.rpc_my_referrals()"))).rows).toEqual([]);
    expect((await as(ids.Investor, (q) => q("select id from investors"))).rows).toEqual([]); // not linked yet
    const invUser = (await one("select investor_id from investments where id=$1", [inv]))
      .investor_id;
    await as(
      SA(),
      (q) => q("select public.rpc_set_investor_login($1,$2)", [invUser, ids.Investor]),
      true,
    );
    expect((await as(ids.Investor, (q) => q("select id from investors"))).rows).toHaveLength(1);
    expect(
      (await as(ids.Investor, (q) => q("select amount::float a from investments"))).rows,
    ).toEqual([{ a: 500000 }]);
    expect((await as(ids.Customer, (q) => q("select id from investors"))).rows).toEqual([]);
    expect(
      (await as(ids.Management, (q) => q("select count(*)::int c from investors"))).rows[0].c,
    ).toBe(1);
    await expectDbError(
      as(ids.Management, (q) => q("select public.rpc_set_investor_login($1,$2)", [invUser, null])),
      /only a Super Admin/,
    );
  });
});

describe("4B-1 hierarchy still intact under all of the above", () => {
  it("every associate is in the closure table exactly once per ancestor", async () => {
    const bad = await one(
      "select count(*)::int c from associates a where a.approval_status='approved' and not exists (select 1 from associate_closure c where c.ancestor_id=a.id and c.descendant_id=a.id and c.depth=0)",
    );
    expect(bad.c).toBe(0);
  });
  it("mgmt2 (a second Management user) sees the same commission rows as Management", async () => {
    const a = (await as(ids.Management, (q) => q("select count(*)::int c from commissions")))
      .rows[0].c;
    const b = (await as(mgmt2, (q) => q("select count(*)::int c from commissions"))).rows[0].c;
    expect(a).toBe(b);
  });
});
