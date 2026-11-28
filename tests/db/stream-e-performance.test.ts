// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collectStatusOf } from "@/lib/payment-collect";
import { comparePlotNo } from "@/lib/plots";
import { cancelWorld, day, type Q, type World } from "./cancel-support";

/**
 * Stream E (migrations 20270530100000..140000): paging / sort / totals moved into SQL. Each new view / SECURITY INVOKER function must return
 * exactly what the old JS computation produced over the same rows, page cleanly, and respect the caller's RLS (a restricted role sees only
 * its scope; anon cannot call anything). PGlite + fixture only.
 */
let w: World;
let emiBooking: string;
let projB: string;
const num = (v: unknown) => Number(v ?? 0);
const paise = (v: unknown) => Math.round(num(v) * 100);

beforeAll(async () => {
  w = await cancelWorld();
  projB = (await w.one("insert into projects (name) values ('Zeta Park') returning id")).id as string;
  // bookings with a derivable price (area x rate - discount): give every plot an area
  const full1 = await w.booking("booked", "full");
  const full2 = await w.booking("booked", "full");
  const emi = await w.booking("booked", "emi");
  emiBooking = emi.id;
  await w.booking("reserved", "full");
  await w.db.query("update plots set area = 2 where project_id = $1", [w.projId]);
  await w.schedule(emi.id, [
    [-10, 100],
    [20, 150],
    [50, 200],
  ]);
  await w.pay(full1.id, 1000);
  await w.pay(full1.id, 250.25);
  await w.pay(full2.id, 5000);
  await w.pay(emi.id, 40);
  // natural-order fixture in a second project
  for (const no of ["10", "2", "A-10", "A-2", "a-3", "B1", "1", "100", "A10", "02x"])
    await w.db.query("insert into plots (project_id, plot_no) values ($1,$2)", [projB, no]);
});
afterAll(async () => {
  await w.db.close();
});
const SA = <T>(fn: (q: Q) => Promise<T>) => w.asSA(fn, false);
const as = <T>(role: string, fn: (q: Q) => Promise<T>) => w.asRole(role, fn);

describe("plot_list natural order + paging (P05)", () => {
  it("orders exactly like comparePlotNo (Intl numeric collation), ties by id", async () => {
    const rows = await SA((q) =>
      q("select plot_no from plot_list where project_id = $1 order by plot_sort_key, id", [projB]),
    );
    const sql = rows.rows.map((r) => r.plot_no as string);
    const js = [...sql].sort(comparePlotNo);
    expect(sql).toEqual(js);
    expect(sql.slice(0, 3)).toEqual(["1", "2", "02x"]);
  });
  it("page 2 continues page 1 with no gap or overlap", async () => {
    const all = (
      await SA((q) => q("select id from plot_list where project_id = $1 order by plot_sort_key, id", [projB]))
    ).rows.map((r) => r.id);
    const page = (n: number) =>
      SA((q) =>
        q("select id from plot_list where project_id = $1 order by plot_sort_key, id limit 4 offset $2", [
          projB,
          (n - 1) * 4,
        ]),
      ).then((r) => r.rows.map((x) => x.id));
    expect([...(await page(1)), ...(await page(2)), ...(await page(3))]).toEqual(all);
  });
  it("is not readable by anon", async () => {
    await expect(w.db.exec("set role anon; select * from plot_list; reset role;")).rejects.toThrow();
    await w.db.exec("reset role");
  });
});

describe("emi_list_due (P16 due-date filter in SQL)", () => {
  it("returns the same bookings as the old unpaid-instalment intersection", async () => {
    for (const [from, to] of [
      [day(-30), day(0)],
      [day(0), day(30)],
      [day(100), day(200)],
      [null, day(60)],
    ]) {
      const fn = await SA((q) =>
        q("select booking_id from emi_list_due($1, $2) order by booking_id", [from, to]),
      );
      const old = await SA((q) =>
        q(
          `select l.booking_id from booking_emi_list l where l.booking_id in (
             select booking_id from emi_instalment_state where remaining_amount > 0
               and ($1::date is null or due_date >= $1) and ($2::date is null or due_date <= $2)) order by 1`,
          [from, to],
        ),
      );
      expect(fn.rows).toEqual(old.rows);
    }
    expect((await SA((q) => q("select * from emi_list_due($1, $2)", [day(-30), day(0)]))).rows.map((r) => r.booking_id)).toEqual([emiBooking]);
  });
  it("a role without EMI visibility gets nothing; anon cannot execute", async () => {
    expect((await as("Investor", (q) => q("select * from emi_list_due(null, null)"))).rows).toHaveLength(0);
    await expect(w.db.exec("set role anon; select * from emi_list_due(null, null); reset role;")).rejects.toThrow();
    await w.db.exec("reset role");
  });
});

describe("payments_filtered_total", () => {
  const oldSum = (role: string, where = "true", p: unknown[] = []) =>
    as(role, (q) =>
      q(
        `select p.amount from payments p join customers c on c.id = p.customer_id join bookings b on b.id = p.booking_id
         join plots pl on pl.id = b.plot_id where ${where}`,
        p,
      ),
    ).then((r) => r.rows.reduce((a, x) => a + paise(x.amount), 0) / 100);
  it("equals the old JS sum (no filter, project, customer name, date)", async () => {
    for (const role of ["Super Admin", "Accounts"]) {
      const t = await as(role, (q) => q("select payments_filtered_total() t"));
      expect(num(t.rows[0].t)).toBe(await oldSum(role));
      expect(num(t.rows[0].t)).toBe(6290.25);
    }
    const byProj = await SA((q) => q("select payments_filtered_total(p_project => $1) t", [projB]));
    expect(num(byProj.rows[0].t)).toBe(0);
    const byName = await SA((q) => q("select payments_filtered_total(p_q => 'asha') t"));
    expect(num(byName.rows[0].t)).toBe(6290.25);
    const none = await SA((q) => q("select payments_filtered_total(p_q => 'nobody') t"));
    expect(num(none.rows[0].t)).toBe(0);
    const future = await SA((q) => q("select payments_filtered_total(p_from => $1) t", [day(1)]));
    expect(num(future.rows[0].t)).toBe(0);
  });
  it("is RLS-scoped: roles without payment access sum nothing; anon cannot execute", async () => {
    for (const r of ["Property Advisor", "Customer", "Investor"]) {
      const t = await as(r, (q) => q("select payments_filtered_total() t"));
      expect(num(t.rows[0].t)).toBe(0);
    }
    await expect(w.db.exec("set role anon; select payments_filtered_total(); reset role;")).rejects.toThrow();
    await w.db.exec("reset role");
  });
});

describe("outstanding_totals / booking_collect_list / collect_summary", () => {
  it("outstanding_totals equals the old JS totals for each state", async () => {
    for (const state of [null, "overdue", "all"]) {
      const where =
        state === "overdue" ? "is_overdue" : state === "all" ? "true" : "outstanding > 0";
      const rows = (await as("Accounts", (q) => q(`select * from booking_outstanding where ${where}`))).rows;
      const t = (await as("Accounts", (q) => q("select * from outstanding_totals(p_state => $1)", [state]))).rows[0];
      expect(num(t.bookings)).toBe(rows.length);
      expect(paise(t.outstanding)).toBe(rows.reduce((a, r) => a + paise(r.outstanding), 0));
      expect(num(t.overdue_bookings)).toBe(rows.filter((r) => r.is_overdue).length);
      expect(paise(t.overdue_amount)).toBe(rows.reduce((a, r) => a + paise(r.overdue_amount), 0));
      expect(num(t.price_not_set)).toBe(rows.filter((r) => r.total_price === null).length);
    }
    const t = (await as("Property Advisor", (q) => q("select * from outstanding_totals(p_state => 'all')"))).rows[0];
    expect(num(t.bookings)).toBe(0);
  });
  it("collect_status matches collectStatusOf and collect_summary matches the old summarize()", async () => {
    const rows = (await as("Accounts", (q) => q("select * from booking_collect_list"))).rows;
    expect(rows.length).toBe(3);
    for (const r of rows)
      expect(r.collect_status).toBe(
        collectStatusOf({
          totalPrice: r.total_price === null ? null : num(r.total_price),
          totalPaid: num(r.total_paid),
          outstanding: r.outstanding === null ? null : num(r.outstanding),
          isOverdue: r.is_overdue === true,
        }),
      );
    const priced = rows.filter((r) => r.total_price !== null);
    const s = (await as("Accounts", (q) => q("select * from collect_summary()"))).rows[0];
    expect(num(s.bookings)).toBe(rows.length);
    expect(paise(s.billed)).toBe(priced.reduce((a, r) => a + paise(r.total_price) + paise(r.penalty_total), 0));
    expect(paise(s.collected)).toBe(rows.reduce((a, r) => a + paise(r.total_paid), 0));
    expect(paise(s.collected_priced)).toBe(priced.reduce((a, r) => a + paise(r.total_paid), 0));
    expect(paise(s.remaining)).toBe(priced.reduce((a, r) => a + Math.max(paise(r.outstanding), 0), 0));
    expect(paise(s.overdue)).toBe(rows.reduce((a, r) => a + paise(r.overdue_amount), 0));
    const counted = ["n_overdue", "n_unpaid", "n_partial", "n_paid", "n_price_not_set"].reduce((a, k) => a + num(s[k]), 0);
    expect(counted).toBe(rows.length);
    const filtered = (await as("Accounts", (q) => q("select * from collect_summary(p_q => 'P1')"))).rows[0];
    expect(num(filtered.bookings)).toBe(rows.filter((r) => String(r.plot_no).includes("P1")).length);
    const adv = (await as("Property Advisor", (q) => q("select * from collect_summary()"))).rows[0];
    expect(num(adv.bookings)).toBe(0);
  });
});

describe("report aggregates", () => {
  it("collected / refunded / expenses by project equal the row sums", async () => {
    const c = (await SA((q) => q("select * from report_collected_by_project()"))).rows;
    expect(c).toHaveLength(1);
    expect(num(c[0].collected)).toBe(6290.25);
    expect(c[0].project_name).toBe("Eco Vista");
    const r = (await SA((q) => q("select * from report_refunded_by_project()"))).rows;
    expect(r).toEqual([]);
    const e = (await SA((q) => q("select * from report_expenses_by_project()"))).rows;
    expect(e).toEqual([]);
    for (const role of ["Property Advisor", "Customer", "Investor"])
      expect((await as(role, (q) => q("select * from report_collected_by_project()"))).rows).toEqual([]);
  });
  it("report_outstanding_summary equals the view sums; payout summary is empty without payouts", async () => {
    const rows = (await as("Accounts", (q) => q("select * from booking_outstanding"))).rows;
    const s = (await as("Accounts", (q) => q("select * from report_outstanding_summary()"))).rows[0];
    expect(num(s.bookings)).toBe(rows.length);
    expect(paise(s.total_paid)).toBe(rows.reduce((a, r) => a + paise(r.total_paid), 0));
    expect(paise(s.outstanding)).toBe(rows.reduce((a, r) => a + paise(r.outstanding), 0));
    const open = (await as("Accounts", (q) => q("select * from report_outstanding_summary(p_status => 'open')"))).rows[0];
    expect(num(open.bookings)).toBe(rows.filter((r) => r.outstanding !== null && num(r.outstanding) > 0).length);
    expect((await SA((q) => q("select * from report_payout_summary()"))).rows).toEqual([]);
  });
});

describe("sales_booking_groups (FR-SLS-001)", () => {
  it("counts confirmed bookings only, value = rate - discount, RLS-scoped", async () => {
    const g = (await SA((q) => q("select * from sales_booking_groups()"))).rows;
    const booked = (await SA((q) => q("select rate, discount from bookings where status = 'booked'"))).rows;
    expect(g.reduce((a, r) => a + num(r.sale_count), 0)).toBe(booked.length);
    expect(g.reduce((a, r) => a + paise(r.sale_value), 0)).toBe(
      booked.reduce((a, r) => a + Math.max(0, paise(r.rate) - paise(r.discount)), 0),
    );
    expect((await SA((q) => q("select * from sales_booking_groups(p_project => $1)", [projB]))).rows).toEqual([]);
    expect((await as("Investor", (q) => q("select * from sales_booking_groups()"))).rows).toEqual([]);
    await expect(w.db.exec("set role anon; select * from sales_booking_groups(); reset role;")).rejects.toThrow();
    await w.db.exec("reset role");
  });
});
