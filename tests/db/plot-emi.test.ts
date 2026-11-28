import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelWorld, type World } from "./cancel-support";
import { withRole } from "./helpers";

/**
 * FR-EMI-005 — plot-level EMI indicator. The service (src/server/services/emi.ts plotEmiIndicators) reads `bookings`, `booking_emi_health` and
 * `booking_emi_amounts` through the caller's own session; these tests run those same selects under each role against the real migrations.
 */
let w: World;
beforeAll(async () => {
  w = await cancelWorld();
}, 120_000);
afterAll(async () => {
  await w.db.close();
});

const BK =
  "select id, plot_id from bookings where plot_id = any($1::uuid[]) and status = 'booked' and payment_plan = 'emi'";
type Ind = {
  colour: string | null;
  o: string;
  oc: number;
  nd: string | null;
  u: string;
  is_closed: boolean;
};
async function indicator(role: string, plotId: string): Promise<Ind | null> {
  return w.asRole(role, async (q) => {
    const bk = (await q(BK, [[plotId]])).rows as { id: string; plot_id: string }[];
    if (bk.length === 0) return null;
    const id = bk[0].id;
    const h = (
      await q("select colour, missed_total from booking_emi_health where booking_id = $1", [id])
    ).rows[0];
    const a = (
      await q(
        "select overdue_amount::text o, overdue_count::int oc, next_due_date::text nd, unpaid_amount::text u, is_closed from booking_emi_amounts where booking_id = $1",
        [id],
      )
    ).rows[0];
    return h && a && !a.is_closed ? ({ colour: h.colour as string | null, ...a } as Ind) : null;
  });
}
const plotStatus = async (plot: string) =>
  (await w.one("select status from plots where id = $1", [plot])).status;

describe("plot EMI indicator: existing colours, nothing recalculated", () => {
  it("Green: every instalment in the future", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [10, 100],
      [40, 100],
    ]);
    const r = await indicator("Super Admin", b.plot);
    expect(r).toMatchObject({ colour: "green", oc: 0 });
    expect(Number(r!.o)).toBe(0);
    expect(r!.nd).not.toBeNull();
  });
  it("Orange: one missed instalment", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-5, 100],
      [30, 100],
    ]);
    expect(await indicator("Accounts", b.plot)).toMatchObject({ colour: "orange", oc: 1 });
  });
  it("Yellow: two consecutive missed", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-40, 100],
      [-10, 100],
      [30, 100],
    ]);
    const r = await indicator("Management", b.plot);
    expect(r).toMatchObject({ colour: "yellow", oc: 2 });
    expect(Number(r!.o)).toBe(200);
  });
  it("Red: three consecutive missed; the PLOT stays Booked (Red EMI is not a plot status)", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-70, 100],
      [-40, 100],
      [-10, 100],
      [30, 100],
    ]);
    expect(await indicator("Sales Admin", b.plot)).toMatchObject({ colour: "red", oc: 3 });
    expect(await plotStatus(b.plot)).toBe("booked");
  });
  it("CD-8: missed, paid, missed, missed has no rule -> colour stays NULL, never guessed", async () => {
    const b = await w.booking("booked", "emi");
    const ids = await w.schedule(b.id, [
      [-90, 100],
      [-60, 100],
      [-30, 100],
      [-5, 100],
    ]);
    await w.pay(b.id, 100, ids[1]);
    const r = await indicator("Super Admin", b.plot);
    expect(r).not.toBeNull();
    expect(r!.colour).toBeNull();
  });
  it("fully paid: nothing unpaid, no next due, no overdue", async () => {
    const b = await w.booking("booked", "emi");
    const ids = await w.schedule(b.id, [
      [-5, 100],
      [20, 100],
    ]);
    await w.pay(b.id, 100, ids[0]);
    await w.pay(b.id, 100, ids[1]);
    const r = await indicator("Super Admin", b.plot);
    expect(r).toMatchObject({ colour: "green", oc: 0, nd: null });
    expect(Number(r!.u)).toBe(0);
  });
});

describe("only an applicable ACTIVE BOOKED EMI booking shows an indicator", () => {
  it("non-EMI (full payment) booked plot: none", async () => {
    const b = await w.booking("booked", "full");
    expect(await indicator("Super Admin", b.plot)).toBeNull();
  });
  it("Reserved plot: none", async () => {
    const b = await w.booking("reserved");
    expect(await indicator("Super Admin", b.plot)).toBeNull();
  });
  it("Available and Blocked plots (no booking): none", async () => {
    const p = (
      await w.one("insert into plots (project_id, plot_no) values ($1,'AV-1') returning id", [
        w.projId,
      ])
    ).id as string;
    const k = (
      await w.one("insert into plots (project_id, plot_no) values ($1,'BL-1') returning id", [
        w.projId,
      ])
    ).id as string;
    await w.db.query("update plots set status = 'blocked' where id = $1", [k]);
    expect(await indicator("Super Admin", p)).toBeNull();
    expect(await indicator("Super Admin", k)).toBeNull();
  });
  it("EMI-plan booking with no schedule yet: none", async () => {
    const b = await w.booking("booked", "emi");
    expect(await indicator("Super Admin", b.plot)).toBeNull();
  });
});

describe("cancelled booking: history stays, the indicator goes", () => {
  it("after Cancel & Release the plot is Available, EMI rows remain, and no colour / overdue / next due is shown", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-70, 100],
      [-40, 100],
      [-10, 100],
      [30, 100],
    ]);
    expect(await indicator("Super Admin", b.plot)).toMatchObject({ colour: "red" });
    const before = Number(
      (await w.one("select count(*)::int n from emi_instalments where booking_id = $1", [b.id])).n,
    );
    const c = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.approve(q, c.id));
    await w.asSA((q) => w.execute(q, c.id));
    expect(await plotStatus(b.plot)).toBe("available");
    expect(
      Number(
        (await w.one("select count(*)::int n from emi_instalments where booking_id = $1", [b.id]))
          .n,
      ),
    ).toBe(before);
    for (const role of ["Super Admin", "Accounts", "Management"])
      expect(await indicator(role, b.plot)).toBeNull();
    // even a direct read of the amounts view reports the booking closed with nothing overdue and no next due date
    const a = await w.asSA(
      async (q) =>
        (
          await q(
            "select overdue_amount::text o, overdue_count::int oc, next_due_date nd, is_closed from booking_emi_amounts where booking_id = $1",
            [b.id],
          )
        ).rows[0],
    );
    expect(a).toMatchObject({ oc: 0, nd: null, is_closed: true });
    expect(Number(a!.o)).toBe(0);
  });
});

describe("role visibility follows existing booking + EMI access; nothing is broadened", () => {
  it("Super Admin, Accounts, Management and Sales Admin see it; Property Advisor, Investor and Customer do not", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-5, 100],
      [30, 100],
    ]);
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect(await indicator(r, b.plot), r).toMatchObject({ colour: "orange" });
    for (const r of ["Property Advisor", "Investor", "Customer"])
      expect(await indicator(r, b.plot), r).toBeNull();
  });
  it("anonymous cannot read the booking or EMI views", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [[-5, 100]]);
    for (const sql of [
      "select id from bookings",
      "select booking_id from booking_emi_health",
      "select booking_id from booking_emi_amounts",
    ]) {
      let denied = false;
      try {
        const rows = await withRole(w.db, "anon", null, async (q) => (await q(sql)).rows, {
          commit: false,
        });
        denied = rows.length === 0;
      } catch {
        denied = true;
      }
      expect(denied, sql).toBe(true);
    }
  });
  it("the plot itself stays readable by a role without EMI access (the indicator is simply absent)", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [[-5, 100]]);
    const seen = await w.asRole(
      "Property Advisor",
      async (q) => (await q("select id from plots where id = $1", [b.plot])).rows.length,
    );
    expect(seen).toBe(1);
    expect(await indicator("Property Advisor", b.plot)).toBeNull();
  });
});

describe("reading the indicator is display-only", () => {
  it("changes no money, EMI, booking, plot or cancellation row", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-70, 100],
      [-40, 100],
      [-10, 100],
    ]);
    const fp = await w.moneyFingerprint();
    const n = async () =>
      JSON.stringify(
        await Promise.all([
          w.count("cancellation_cases"),
          w.count("bookings"),
          w.count("plots"),
          w.count("emi_red_approvals"),
        ]),
      );
    const s = await n();
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      await indicator(r, b.plot);
    expect(await w.moneyFingerprint()).toBe(fp);
    expect(await n()).toBe(s);
    expect(await plotStatus(b.plot)).toBe("booked");
  });
});
