/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, freshDb } from "./helpers";

const root = process.cwd();
const U = {
  sa: "20000000-0000-4000-8000-000000000001",
  mgmt: "20000000-0000-4000-8000-000000000003",
  acc: "20000000-0000-4000-8000-000000000004",
  sadm: "20000000-0000-4000-8000-000000000005",
  lead: "20000000-0000-4000-8000-000000000008",
  mid: "20000000-0000-4000-8000-000000000009",
  unlinked: "20000000-0000-4000-8000-000000000010",
  customer: "20000000-0000-4000-8000-000000000012",
  investor: "20000000-0000-4000-8000-000000000014",
  pa: "20000000-0000-4000-8000-000000000022",
  spa: "20000000-0000-4000-8000-000000000023",
};

/** The Sales & Sales Team seed (4B–4H): data, invariants, idempotency and role isolation on top of the comprehensive seed. */
describe("sales team seed", () => {
  let db: PGlite;
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const as = <T>(
    u: string,
    fn: (qq: (s: string, p?: unknown[]) => Promise<{ rows: any[] }>) => Promise<T>,
  ) => asUser(db, u, fn as never) as Promise<T>;

  beforeAll(async () => {
    db = await freshDb();
    await db.exec(
      fs.readFileSync(path.join(root, "supabase/seeds/comprehensive_seed.sql"), "utf8"),
    );
    await db.exec(fs.readFileSync(path.join(root, "supabase/seeds/sales_team_seed.sql"), "utf8"));
  }, 600_000);
  afterAll(async () => {
    await db.close();
  });

  it("is idempotent: a second run changes nothing", async () => {
    const before = (
      await q(
        "select (select count(*) from associates)::int a, (select count(*) from commissions)::int c, (select count(*) from payouts)::int p",
      )
    )[0];
    await db.exec(fs.readFileSync(path.join(root, "supabase/seeds/sales_team_seed.sql"), "utf8"));
    const after = (
      await q(
        "select (select count(*) from associates)::int a, (select count(*) from commissions)::int c, (select count(*) from payouts)::int p",
      )
    )[0];
    expect(after).toEqual(before);
  });

  it("builds a hierarchy with sponsors, Sponsor Codes only from SPA up, and join states", async () => {
    const a = await q(
      "select a.full_name n, r.code::text r, a.sponsor_code, a.approval_status s from associates a join ranks r on r.id=a.rank_id where a.full_name like 'ZZ-SALES%' order by a.full_name",
    );
    expect(a.length).toBeGreaterThanOrEqual(15);
    expect(a.filter((x) => x.s === "pending").length).toBe(2);
    expect(a.filter((x) => x.s === "rejected").length).toBe(1);
    for (const x of a) if (x.s === "approved") expect(!!x.sponsor_code).toBe(!["PA"].includes(x.r));
    const depth = (await q("select max(depth)::int d from associate_closure"))[0].d;
    expect(depth).toBeGreaterThanOrEqual(4);
  });

  it("commission: all four types exist and every line is consistent", async () => {
    const t = (await q("select type, count(*)::int c from commissions group by type"))
      .map((r) => r.type)
      .sort();
    expect(t).toEqual(["direct", "incentive", "leadership", "sponsor"]);
    expect(
      (
        await q(
          "select count(*)::int c from commissions where type='direct' and abs(amount - round(base * pct / 100, 2)) > 0.001",
        )
      )[0].c,
    ).toBe(0);
    expect(
      (
        await q(
          "select count(*)::int c from commissions c where c.status='paid' and c.payout_id is null",
        )
      )[0].c,
    ).toBe(0);
    // the company sale generated nothing
    expect(
      (
        await q(
          "select count(*)::int c from bookings b where b.associate_id is null and exists (select 1 from commissions c where c.booking_id=b.id)",
        )
      )[0].c,
    ).toBe(0);
  });

  it("payouts cover paid, verified and generated stages", async () => {
    const s = (await q("select distinct status from payouts order by status")).map((r) => r.status);
    expect(s).toEqual(expect.arrayContaining(["paid", "verified", "generated"]));
    expect(
      (
        await q(
          "select count(*)::int c from payouts p where p.total_amount <> (select sum(amount) from commissions c where c.payout_id=p.id)",
        )
      )[0].c,
    ).toBe(0);
  });

  it("investors: pending and verified, sponsor commission only for the verified one", async () => {
    expect(
      (
        await q("select count(*)::int c from investments where payment_status='received_verified'")
      )[0].c,
    ).toBe(1);
    expect((await q("select count(*)::int c from commissions where type='sponsor'"))[0].c).toBe(1);
  });

  it("isolation by role", async () => {
    // Advisors: PA sees himself only; SPA sees himself + downline; lead (CBP) sees his big downline; unlinked sees nothing
    const names = (u: string) =>
      as(u, (qq) =>
        qq("select full_name from associates where approval_status='approved' order by full_name"),
      ).then((r) => r.rows.map((x) => x.full_name as string));
    const pa = await names(U.pa);
    expect(pa).toEqual(["ZZ-SALES Tarun PA"]);
    const spa = await names(U.spa);
    expect(spa).toEqual(
      expect.arrayContaining([
        "ZZ-SALES Sunita SPA",
        "ZZ-SALES Tarun PA",
        "ZZ-SALES Uma PA",
        "ZZ-SALES Approved Jai",
      ]),
    );
    expect(spa).not.toContain("ZZ-SALES Root TM");
    expect((await names(U.lead)).length).toBeGreaterThan(spa.length);
    expect(await names(U.unlinked)).toEqual([]);
    // commissions: PA only his own lines
    const own = await as(U.pa, (qq) =>
      qq(
        "select distinct a.full_name n from commissions c join associates a on a.id=c.associate_id",
      ),
    );
    expect(own.rows.map((r) => r.n)).toEqual(["ZZ-SALES Tarun PA"]);
    // PA sees his own customers + bookings only
    expect(
      (await as(U.pa, (qq) => qq("select name from customers"))).rows.map((r) => r.name),
    ).toEqual(["ZZ-SALES Customer of Tarun"]);
    expect((await as(U.pa, (qq) => qq("select count(*)::int c from bookings"))).rows[0].c).toBe(10);
    // payouts and investors
    expect(
      (await as(U.pa, (qq) => qq("select distinct status from payouts"))).rows.map((r) => r.status),
    ).toEqual(["paid"]);
    expect((await as(U.customer, (qq) => qq("select id from commissions"))).rows).toEqual([]);
    expect(
      (await as(U.investor, (qq) => qq("select count(*)::int c from investments"))).rows[0].c,
    ).toBe(1);
    expect((await as(U.pa, (qq) => qq("select count(*)::int c from investments"))).rows[0].c).toBe(
      0,
    );
    expect(
      (await as(U.spa, (qq) => qq("select count(*)::int c from public.rpc_my_referrals()"))).rows[0]
        .c,
    ).toBe(2);
    // staff
    expect(
      (await as(U.acc, (qq) => qq("select count(*)::int c from payouts"))).rows[0].c,
    ).toBeGreaterThan(3);
    expect(
      (await as(U.mgmt, (qq) => qq("select count(*)::int c from associates"))).rows[0].c,
    ).toBeGreaterThan(40);
    expect(
      (await as(U.sadm, (qq) => qq("select count(*)::int c from commissions"))).rows[0].c,
    ).toBe(0);
  });

  it("Tarun reached the target: eligible for SPA, promotion waits on the Super Admin", async () => {
    const p = (
      await as(U.pa, (qq) =>
        qq(
          "select public.rpc_career_progress(a.id) r from associates a where a.full_name='ZZ-SALES Tarun PA'",
        ),
      )
    ).rows[0].r;
    expect(p.sales).toBe(10);
    expect(p.eligible).toBe(true);
    const inc = (
      await q(
        "select count(*)::int c from commissions c join associates a on a.id=c.associate_id where a.full_name='ZZ-SALES Tarun PA' and c.type='incentive'",
      )
    )[0].c;
    expect(inc).toBe(10);
  });
});
