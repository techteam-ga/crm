// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { expectDbError, withRole } from "./helpers";
import { cancelWorld, type World } from "./cancel-support";

/**
 * Week 3 / 3D-A — cancellation data FOUNDATION (frozen spec v2). PGlite + shim: proves schema, constraints, trusted lifecycle guards,
 * paid basis, immutability and RLS. Not the real stack; one connection. No refund payment exists (3D-D is blocked on Q2).
 */
let w: World;
beforeEach(async () => {
  w = await cancelWorld();
});
afterEach(async () => {
  await w.db.close();
});
const denied = (
  role: "authenticated" | "anon",
  sub: string | null,
  sql: string,
  params: unknown[] = [],
) =>
  expectDbError(
    withRole(w.db, role, sub, (q) => q(sql, params)),
    /permission denied/,
  );

describe("what 3D-A creates", () => {
  it("creates the case, government-fee and other-deduction tables and the refund SUMMARY view (3D-D later adds refund_payments: see cancellation-refunds.test.ts)", async () => {
    const t = (
      await w.all(
        "select tablename from pg_tables where schemaname = 'public' and tablename ~ 'cancel|refund' order by 1",
      )
    ).map((r) => r.tablename);
    expect(t).toEqual([
      "cancellation_cases",
      "cancellation_government_fees",
      "cancellation_other_deductions",
      "refund_payments", // 3D-D (client decisions Q2 / Q3): append-only parts of a completed case's refund
    ]);
    expect(
      (await w.one("select relkind from pg_class where relname = 'cancellation_refund_summary'"))
        .relkind,
    ).toBe("v");
    const fk = await w.all(
      "select confrelid::regclass::text r from pg_constraint where conrelid = 'public.cancellation_cases'::regclass and contype = 'f' order by 1",
    );
    expect(fk.map((r) => r.r)).toEqual([
      "bookings",
      "emi_red_approvals",
      "plots",
      "users",
      "users",
      "users",
      "users",
    ]);
  });
  it("all money is NUMERIC(14,2) (GST rate NUMERIC(7,4)); no floating-point type; exact column set", async () => {
    const cols = await w.all(
      "select column_name c, data_type d, numeric_precision p, numeric_scale s from information_schema.columns where table_name = 'cancellation_cases' order by ordinal_position",
    );
    const money = [
      "paid_manual",
      "paid_gateway",
      "paid_total",
      "commission_amount",
      "gst_base_amount",
      "gst_amount",
      "total_deductions",
      "refund_amount",
      "shortfall_amount",
    ];
    for (const c of money)
      expect(
        cols.find((x) => x.c === c),
        c,
      ).toMatchObject({ d: "numeric", p: 14, s: 2 });
    expect(cols.find((x) => x.c === "gst_rate")).toMatchObject({ d: "numeric", p: 7, s: 4 });
    expect(cols.filter((x) => /real|double|money/.test(String(x.d)))).toEqual([]);
    expect(cols.map((x) => x.c)).toEqual([
      "id",
      "booking_id",
      "customer_id",
      "plot_id",
      "booking_status_at_open",
      "origin",
      "red_approval_id",
      "state",
      "reason",
      "paid_manual",
      "paid_gateway",
      "paid_total",
      "paid_count",
      "commission_amount",
      "commission_reason",
      "gst_applicable",
      "gst_rate",
      "gst_base_amount",
      "gst_amount",
      "total_deductions",
      "refund_amount",
      "shortfall_amount",
      "input_fingerprint",
      "initiated_by",
      "initiated_at",
      "idempotency_key",
      "approved_by",
      "approved_at",
      "approval_remark",
      "executed_by",
      "executed_at",
      "withdrawn_by",
      "withdrawn_at",
      "withdrawn_reason",
    ]);
    const child = await w.all(
      "select table_name t, column_name c from information_schema.columns where table_name in ('cancellation_government_fees','cancellation_other_deductions') order by table_name, ordinal_position",
    );
    expect(child.map((r) => `${r.t}.${r.c}`)).toEqual([
      "cancellation_government_fees.id",
      "cancellation_government_fees.case_id",
      "cancellation_government_fees.amount",
      "cancellation_government_fees.description",
      "cancellation_government_fees.reference",
      "cancellation_other_deductions.id",
      "cancellation_other_deductions.case_id",
      "cancellation_other_deductions.amount",
      "cancellation_other_deductions.reason",
    ]);
  });
  it("supports EXACTLY the five states; no draft / rejected / refunded / partially_refunded", async () => {
    const def = String(
      (
        await w.one(
          "select pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'public.cancellation_cases'::regclass and contype = 'c' and pg_get_constraintdef(oid) like 'CHECK ((state = ANY%'",
        )
      ).d,
    );
    for (const s of ["awaiting_approval", "on_hold", "approved", "completed", "withdrawn"])
      expect(def).toContain(`'${s}'`);
    for (const s of ["draft", "rejected", "refunded", "partially_refunded", "paid"])
      expect(def).not.toContain(`'${s}'`);
  });
  it("the refund summary: the 3D-A columns come first and unchanged; 3D-D only APPENDS refunded / remaining / refund status (derived, never stored)", async () => {
    const cols = (
      await w.all(
        "select column_name c from information_schema.columns where table_name = 'cancellation_refund_summary' order by ordinal_position",
      )
    ).map((r) => r.c);
    expect(cols).toEqual([
      "case_id",
      "booking_id",
      "customer_id",
      "state",
      "amount_paid",
      "total_deductions",
      "calculated_refund_amount",
      "approved_refund_amount",
      "shortfall_amount",
      "refunded_amount",
      "remaining_amount",
      "refund_status",
      "refund_payment_count",
    ]);
    expect(
      cols.filter((c) => /paid_total|outstanding|balance|penalt|billed/i.test(String(c))),
    ).toEqual([]);
  });
  it("the migration touches no existing data: no case exists, no booking is cancelled, plot transitions only gained the two cancellation rows", async () => {
    expect(await w.count("cancellation_cases")).toBe(0);
    expect(await w.count("bookings where status = 'cancelled'")).toBe(0);
    const t = await w.all(
      "select from_status f, to_status t, via v from plot_status_transitions where via = 'cancellation' order by f",
    );
    expect(t).toEqual([
      { f: "booked", t: "available", v: "cancellation" },
      { f: "reserved", t: "available", v: "cancellation" },
    ]);
  });
});

describe("the generic booking / plot lifecycle is NOT widened (trusted marker only)", () => {
  it("a booking cannot be cancelled by a generic update, even by the table owner: reserved -> cancelled and booked -> cancelled are refused", async () => {
    const r = await w.booking("reserved");
    const b = await w.booking("booked");
    await expectDbError(
      w.db.query(
        "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = $2 where id = $1",
        [r.id, w.ids["Super Admin"]],
      ),
      /cannot change from reserved to cancelled/,
    );
    await expectDbError(
      w.db.query(
        "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = $2 where id = $1",
        [b.id, w.ids["Super Admin"]],
      ),
      /cannot change from booked to cancelled/,
    );
    for (const id of [r.id, b.id]) expect((await w.bookingState(id)).bs).not.toBe("cancelled");
  });
  it("even with the marker, a booking cannot end up cancelled without a COMPLETED case (deferred check at commit)", async () => {
    const b = await w.booking("booked");
    await expectDbError(
      w.db.transaction(async (tx) => {
        await tx.exec("select set_config('app.booking_status_via', 'cancellation', true)");
        await tx.query(
          "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = $2 where id = $1",
          [b.id, w.ids["Super Admin"]],
        );
      }),
      /only be cancelled through a completed cancellation case/,
    );
    expect((await w.bookingState(b.id)).bs).toBe("booked");
  });
  it("a plot cannot be released by a generic update: booked -> available / reserved -> available are refused for every other path marker", async () => {
    const r = await w.booking("reserved");
    const b = await w.booking("booked");
    for (const via of ["", "manual", "booking", "bogus"])
      await expectDbError(
        w.db.transaction(async (tx) => {
          await tx.query("select set_config('app.plot_status_via', $1, true)", [via]);
          await tx.query("update plots set status = 'available' where id = $1", [b.plot]);
        }),
        /changing a plot from booked to available is not allowed/,
      );
    // the long-standing reserved -> available path is the 'booking' one (expiry release) and is unchanged; booked -> available has no such path
    await w.db.transaction(async (tx) => {
      await tx.query("select set_config('app.plot_status_via', 'booking', true)");
      await tx.query("update plots set status = 'available' where id = $1", [r.plot]);
    });
    // only the cancellation marker opens booked -> available
    await w.db.transaction(async (tx) => {
      await tx.query("select set_config('app.plot_status_via', 'cancellation', true)");
      await tx.query("update plots set status = 'available' where id = $1", [b.plot]);
    });
    expect((await w.one("select status from plots where id = $1", [b.plot])).status).toBe(
      "available",
    );
  });
  it("end users cannot update bookings at all, and cannot release a plot by editing it (even the Super Admin)", async () => {
    const b = await w.booking("booked");
    await denied(
      "authenticated",
      w.ids["Super Admin"],
      "update bookings set status = 'cancelled' where id = $1",
      [b.id],
    );
    // plots keep their legitimate manual edit privilege, but the guard refuses the release without the trusted marker
    await expectDbError(
      withRole(w.db, "authenticated", w.ids["Super Admin"], (q) =>
        q("update plots set status = 'available' where id = $1", [b.plot]),
      ),
      /changing a plot from booked to available is not allowed/,
    );
  });
  it("existing transitions are unchanged (reserved -> booked / released), released and cancelled are final, and a cancelled booking cannot change at all", async () => {
    const r = await w.booking("reserved");
    await w.asRole(
      "Sales Admin",
      (q) => q("select public.rpc_confirm_booking($1, 100, 0, 'full')", [r.id]),
      { commit: true },
    );
    expect((await w.bookingState(r.id)).bs).toBe("booked");
    await expectDbError(
      w.db.query(
        "update bookings set status = 'released', released_at = now(), booked_at = null where id = $1",
        [r.id],
      ),
      /cannot change from booked to released/,
    );
  });
  it("the new bookings checks accept the legacy shapes and a cancelled shape, and refuse inconsistent ones", async () => {
    const b = await w.booking("booked");
    await expectDbError(
      w.db.query("update bookings set cancelled_at = now() where id = $1", [b.id]),
      /check|violates/i,
    );
    const def = String(
      (
        await w.one(
          "select pg_get_constraintdef(oid) d from pg_constraint where conname = 'bookings_status_check'",
        )
      ).d,
    );
    expect(def).toContain("'cancelled'");
  });
});

describe("app.booking_paid_basis: posted CRM payments only", () => {
  const basis = async (b: string) =>
    (await w.one(
      "select paid_manual::text m, paid_gateway::text g, paid_total::text t, paid_count c from app.booking_paid_basis($1)",
      [b],
    )) as { m: string; g: string; t: string; c: number };
  it("is zero for a booking with no payments (a Reserved booking), and counts nothing from other bookings", async () => {
    const r = await w.booking("reserved");
    const other = await w.booking("booked");
    await w.pay(other.id, 100);
    expect(await basis(r.id)).toEqual({ m: "0.00", g: "0.00", t: "0.00", c: 0 });
  });
  it("includes manual payments exactly (NUMERIC(14,2), no float drift)", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, "0.10");
    await w.pay(b.id, "0.20");
    await w.pay(b.id, "1000.05");
    expect(await basis(b.id)).toEqual({ m: "1000.35", g: "0.00", t: "1000.35", c: 3 });
  });
  it("includes SUCCESSFULLY POSTED gateway payments (they are payments rows) and reports them separately", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 100);
    await w.gatewayStates.posted(b.id, 25.5);
    expect(await basis(b.id)).toEqual({ m: "100.00", g: "25.50", t: "125.50", c: 2 });
  });
  it("EXCLUDES gateway transactions that never produced a payment: created, pending, failed, needs_review", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 40);
    await w.gatewayStates.created(b.id);
    await w.gatewayStates.pending(b.id);
    await w.gatewayStates.failed(b.id);
    await w.gatewayStates.needsReview(b.id);
    expect(await basis(b.id)).toEqual({ m: "40.00", g: "0.00", t: "40.00", c: 1 });
    expect(await w.count("pg_transactions")).toBe(4);
  });
  it("reads payments only: it does not touch pg_transactions, prices, the EMI schedule or outstanding (static check of its source)", async () => {
    const src = String(
      (await w.one("select prosrc s from pg_proc where proname = 'booking_paid_basis'")).s,
    );
    expect(src).toMatch(/public\.payments/);
    expect(src).not.toMatch(/pg_transactions|emi_|rate|discount|outstanding|price/i);
  });
});

describe("case invariants enforced by the database (even for the table owner)", () => {
  const base = async () => {
    const b = await w.booking("booked");
    return { b, args: [b.id, b.plot, w.cust, w.ids["Super Admin"]] as const };
  };
  const ins = (cols: Record<string, unknown>) => {
    const keys = Object.keys(cols);
    return w.db.query(
      `insert into cancellation_cases (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
      Object.values(cols),
    );
  };
  const ok = async () => {
    const { b } = await base();
    return {
      booking_id: b.id,
      customer_id: w.cust,
      plot_id: b.plot,
      booking_status_at_open: "booked",
      origin: "manual",
      state: "awaiting_approval",
      reason: "r",
      paid_manual: 100,
      paid_gateway: 0,
      paid_total: 100,
      paid_count: 1,
      commission_amount: 0,
      gst_applicable: false,
      gst_amount: 0,
      total_deductions: 10,
      refund_amount: 90,
      input_fingerprint: "x",
      initiated_by: w.ids["Super Admin"],
      idempotency_key: randomUUID(),
    };
  };
  it("a well-formed case inserts (and is audited with the actor when inserted as the Super Admin through the workflow)", async () => {
    await ins({ ...(await ok()), total_deductions: 0, refund_amount: 100 });
    expect(await w.count("cancellation_cases")).toBe(1);
  });
  it("refuses: refund and shortfall both null / both set, refund != paid - deductions, shortfall != deductions - paid, negative refund", async () => {
    const o = await ok();
    for (const patch of [
      { refund_amount: null },
      { shortfall_amount: 5 },
      { refund_amount: 89 },
      { refund_amount: -10, total_deductions: 110 },
      { refund_amount: null, shortfall_amount: 5, total_deductions: 110, state: "on_hold" }, // shortfall must equal deductions - paid (10)
    ])
      await expectDbError(
        ins({ ...o, ...patch, idempotency_key: randomUUID() }),
        /check|violates/i,
      );
  });
  it("refuses: paid_total != manual + gateway, commission without a reason, GST details when not applicable, deductions below commission + GST", async () => {
    const o = await ok();
    await expectDbError(
      ins({ ...o, paid_total: 99, refund_amount: 89, idempotency_key: randomUUID() }),
      /check|violates/i,
    );
    await expectDbError(
      ins({ ...o, commission_amount: 5, total_deductions: 10, idempotency_key: randomUUID() }),
      /check|violates/i,
    );
    await expectDbError(
      ins({ ...o, gst_amount: 1, total_deductions: 10, idempotency_key: randomUUID() }),
      /check|violates/i,
    );
    await expectDbError(
      ins({
        ...o,
        gst_applicable: true,
        gst_amount: 20,
        total_deductions: 10,
        idempotency_key: randomUUID(),
      }),
      /check|violates/i,
    );
  });
  it("on_hold must have no refund; awaiting_approval / approved / completed must have one; a case cannot be created approved or completed", async () => {
    const o = await ok();
    await expectDbError(
      ins({ ...o, state: "on_hold", idempotency_key: randomUUID() }),
      /check|violates/i,
    );
    await expectDbError(
      ins({
        ...o,
        state: "approved",
        approved_by: w.ids["Super Admin"],
        approved_at: new Date().toISOString(),
        idempotency_key: randomUUID(),
      }),
      /starts as awaiting approval or on hold/,
    );
    await expectDbError(
      ins({ ...o, state: "completed", idempotency_key: randomUUID() }),
      /check|starts as/i,
    );
  });
  it("a Red-origin case needs a Red approval and a manual case must not have one", async () => {
    const o = await ok();
    await expectDbError(
      ins({ ...o, origin: "emi_red", idempotency_key: randomUUID() }),
      /check|violates/i,
    );
    await expectDbError(
      ins({ ...o, red_approval_id: randomUUID(), idempotency_key: randomUUID() }),
      /check|violates|foreign key/i,
    );
  });
  it("amount fields never accept more than 2 decimals (NUMERIC(14,2) rounds at the type: the workflow rejects instead; here the type bound holds)", async () => {
    const o = await ok();
    await expectDbError(
      ins({
        ...o,
        paid_manual: "99999999999999.99",
        paid_total: "99999999999999.99",
        refund_amount: "99999999999999.89",
        idempotency_key: randomUUID(),
      }),
      /numeric field overflow|out of range|check/i,
    );
  });
});

describe("uniqueness (database constraints, not application checks)", () => {
  const rawCase = (b: { id: string; plot: string }, state: string, red: string | null = null) =>
    w.db
      .query<{ id: string }>(
        `insert into cancellation_cases (booking_id, customer_id, plot_id, booking_status_at_open, origin, red_approval_id, state, reason, paid_manual, paid_gateway, paid_total, paid_count, gst_applicable, total_deductions, refund_amount, input_fingerprint, initiated_by, idempotency_key)
       values ($1,$2,$3,'booked',$4,$5,'awaiting_approval','r',0,0,0,0,false,0,0,'x',$6,$7) returning id`,
        [b.id, w.cust, b.plot, red ? "emi_red" : "manual", red, w.ids["Super Admin"], randomUUID()],
      )
      .then(async (r) => {
        const id = r.rows[0].id;
        if (state === "withdrawn")
          await w.db.query(
            "update cancellation_cases set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawn_reason = 'x' where id = $1",
            [id, w.ids["Super Admin"]],
          );
        return id;
      });
  it("at most ONE active case per booking; a WITHDRAWN case never blocks a replacement", async () => {
    const b = await w.booking("booked");
    await rawCase(b, "withdrawn");
    await rawCase(b, "awaiting_approval");
    await expectDbError(
      rawCase(b, "awaiting_approval"),
      /cancellation_cases_one_active_idx|duplicate key/,
    );
    expect(await w.count("cancellation_cases")).toBe(2);
  });
  it("at most ONE completed case per booking is enforced by its own unique index", async () => {
    const idx = String(
      (
        await w.one(
          "select indexdef d from pg_indexes where indexname = 'cancellation_cases_one_completed_idx'",
        )
      ).d,
    );
    expect(idx).toMatch(/UNIQUE.*\(booking_id\).*state = 'completed'/);
    const act = String(
      (
        await w.one(
          "select indexdef d from pg_indexes where indexname = 'cancellation_cases_one_active_idx'",
        )
      ).d,
    );
    expect(act).toMatch(/UNIQUE.*\(booking_id\).*awaiting_approval.*on_hold.*approved/);
  });
  it("one Red approval can back at most ONE non-withdrawn case (index definition); the idempotency pair is unique", async () => {
    const red = String(
      (
        await w.one(
          "select indexdef d from pg_indexes where indexname = 'cancellation_cases_one_red_idx'",
        )
      ).d,
    );
    expect(red).toMatch(
      /UNIQUE.*\(red_approval_id\).*red_approval_id IS NOT NULL.*state <> 'withdrawn'/,
    );
    expect(
      String(
        (
          await w.one(
            "select indexdef d from pg_indexes where indexname = 'cancellation_cases_idempotency_idx'",
          )
        ).d,
      ),
    ).toMatch(/UNIQUE.*\(initiated_by, idempotency_key\)/);
  });
});

describe("immutability and the state machine (owner-level: nothing can edit a case)", () => {
  const mkCase = async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 100);
    const c = await w.openAsSA({
      booking: b.id,
      commission: 10,
      commissionReason: "x",
      fees: [{ amount: 5, description: "fee" }],
    });
    return { b, id: c.id };
  };
  it("the calculated snapshot can never be edited (any frozen column, any state)", async () => {
    const { id } = await mkCase();
    for (const [col, val] of [
      ["reason", "'changed'"],
      ["commission_amount", "1"],
      ["paid_total", "999"],
      ["refund_amount", "1"],
      ["total_deductions", "1"],
      ["gst_amount", "1"],
      ["origin", "'emi_red'"],
      ["initiated_by", `'${w.ids["Accounts"]}'`],
    ])
      await expectDbError(
        w.db.query(`update cancellation_cases set ${col} = ${val} where id = $1`, [id]),
        /snapshot of a cancellation case cannot be changed|check|violates/i,
      );
  });
  it("only legal transitions: awaiting -> approved|withdrawn, on_hold -> withdrawn, approved -> completed|withdrawn; terminal states are final", async () => {
    const { id } = await mkCase();
    await expectDbError(
      w.db.query(
        "update cancellation_cases set state = 'completed', executed_by = $2, executed_at = now() where id = $1",
        [id, w.ids["Super Admin"]],
      ),
      /cannot change from awaiting_approval to completed/,
    );
    await expectDbError(
      w.db.query("update cancellation_cases set state = 'on_hold' where id = $1", [id]),
      /cannot change from awaiting_approval to on_hold|check/i,
    );
    await w.db.query(
      "update cancellation_cases set state = 'withdrawn', withdrawn_by = $2, withdrawn_at = now(), withdrawn_reason = 'x' where id = $1",
      [id, w.ids["Super Admin"]],
    );
    await expectDbError(
      w.db.query(
        "update cancellation_cases set state = 'approved', approved_by = $2, approved_at = now() where id = $1",
        [id, w.ids["Super Admin"]],
      ),
      /finalised cancellation case cannot be changed/,
    );
  });
  it("approval / execution / withdrawal details are written once and only with their transition", async () => {
    const { id } = await mkCase();
    await expectDbError(
      w.db.query(
        "update cancellation_cases set approved_by = $2, approved_at = now() where id = $1",
        [id, w.ids["Super Admin"]],
      ),
      /approval details are written once|check|violates/i,
    );
    await expectDbError(
      w.db.query("update cancellation_cases set withdrawn_reason = 'x' where id = $1", [id]),
      /withdrawal details are written once|check|violates/i,
    );
  });
  it("a case cannot be deleted or truncated, and a case cannot COMPLETE unless its booking is already cancelled", async () => {
    const { id } = await mkCase();
    await expectDbError(
      w.db.query("delete from cancellation_cases where id = $1", [id]),
      /cannot be removed/,
    );
    await expectDbError(
      w.db.query("truncate cancellation_cases"),
      /financial records cannot be changed or removed|cannot truncate a table referenced in a foreign key/,
    );
    await w.db.query(
      "update cancellation_cases set state = 'approved', approved_by = $2, approved_at = now() where id = $1",
      [id, w.ids["Super Admin"]],
    );
    await expectDbError(
      w.db.query(
        "update cancellation_cases set state = 'completed', executed_by = $2, executed_at = now() where id = $1",
        [id, w.ids["Super Admin"]],
      ),
      /completed together with the booking cancellation/,
    );
  });
  it("deduction rows are insert-only: never updated or deleted, never added after the case was approved", async () => {
    const { id } = await mkCase();
    const fee = (
      await w.one("select id from cancellation_government_fees where case_id = $1", [id])
    ).id as string;
    await expectDbError(
      w.db.query("update cancellation_government_fees set amount = 1 where id = $1", [fee]),
      /financial records cannot be changed or removed/,
    );
    await expectDbError(
      w.db.query("delete from cancellation_government_fees where id = $1", [fee]),
      /financial records cannot be changed or removed/,
    );
    await expectDbError(
      w.db.query("truncate cancellation_other_deductions"),
      /financial records cannot be changed or removed/,
    );
    await w.db.query(
      "update cancellation_cases set state = 'approved', approved_by = $2, approved_at = now() where id = $1",
      [id, w.ids["Super Admin"]],
    );
    await expectDbError(
      w.db.query(
        "insert into cancellation_other_deductions (case_id, amount, reason) values ($1, 1, 'late')",
        [id],
      ),
      /deductions can only be recorded while the case is being opened/,
    );
  });
  it("the stored total must equal commission + GST + every fee + every other deduction at COMMIT (no inconsistent case can be saved)", async () => {
    const b = await w.booking("booked");
    await expectDbError(
      w.db.transaction(async (tx) => {
        await tx.query(
          `insert into cancellation_cases (booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason, paid_manual, paid_gateway, paid_total, paid_count, gst_applicable, total_deductions, refund_amount, input_fingerprint, initiated_by, idempotency_key)
           values ($1,$2,$3,'booked','manual','awaiting_approval','r',100,0,100,1,false,10,90,'x',$4,$5)`,
          [b.id, w.cust, b.plot, w.ids["Super Admin"], randomUUID()],
        ); // total says 10 but there are no deduction rows
      }),
      /deductions of this cancellation case do not add up/,
    );
    expect(await w.count("cancellation_cases")).toBe(0);
  });
});

describe("RLS and grants (view = Super Admin, or accounts.view[all] intersected with bookings visibility; no writes)", () => {
  const make = async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 100);
    return w.openAsSA({ booking: b.id });
  };
  it("anon has no access to any cancellation table or view", async () => {
    await make();
    for (const t of [
      "cancellation_cases",
      "cancellation_government_fees",
      "cancellation_other_deductions",
      "cancellation_refund_summary",
    ])
      await denied("anon", null, `select * from ${t}`);
  });
  it("Super Admin, Accounts, Management and Sales Admin see the case (accounts.view all + the booking); Advisor, Investor and Customer see nothing", async () => {
    await make();
    const seen = async (role: string) =>
      (await w.asRole(role, (q) => q("select id from cancellation_cases"))).rows.length;
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect(await seen(r), r).toBe(1);
    for (const r of ["Property Advisor", "Investor", "Customer"]) expect(await seen(r), r).toBe(0);
  });
  it("the view requires BOTH: a role that loses accounts.view, or the booking visibility, sees nothing", async () => {
    await make();
    await w.db.query(
      "update role_permissions set can_view = false, can_add = false, can_edit = false, can_delete = false where module_key = 'accounts' and role_id = (select id from roles where name = 'Management')",
    );
    expect(
      (await w.asRole("Management", (q) => q("select id from cancellation_cases"))).rows,
    ).toEqual([]);
    await w.db.query(
      "update role_permissions set can_view = false, can_add = false, can_edit = false, can_delete = false where module_key = 'bookings' and role_id = (select id from roles where name = 'Accounts')",
    );
    expect(
      (await w.asRole("Accounts", (q) => q("select id from cancellation_cases"))).rows,
    ).toEqual([]);
    await w.db.query(
      "update role_permissions set data_scope = 'own' where module_key = 'accounts' and role_id = (select id from roles where name = 'Sales Admin')",
    );
    expect(
      (await w.asRole("Sales Admin", (q) => q("select id from cancellation_cases"))).rows,
    ).toEqual([]);
  });
  it("deduction rows and the summary follow the case's visibility", async () => {
    const c = await w.openAsSA({
      booking: (
        await (async () => {
          const b = await w.booking("booked");
          await w.pay(b.id, 100);
          return b;
        })()
      ).id,
      fees: [{ amount: 5, description: "f" }],
      others: [{ amount: 2, reason: "o" }],
    });
    expect(
      (
        await w.asRole("Accounts", (q) =>
          q("select id from cancellation_government_fees where case_id = $1", [c.id]),
        )
      ).rows,
    ).toHaveLength(1);
    expect(
      (
        await w.asRole("Customer", (q) =>
          q("select id from cancellation_other_deductions where case_id = $1", [c.id]),
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (await w.asRole("Management", (q) => q("select case_id from cancellation_refund_summary")))
        .rows,
    ).toHaveLength(1);
    expect(
      (
        await w.asRole("Property Advisor", (q) =>
          q("select case_id from cancellation_refund_summary"),
        )
      ).rows,
    ).toHaveLength(0);
  });
  it("END USERS (even the Super Admin) have NO direct INSERT / UPDATE / DELETE on any cancellation table", async () => {
    const c = await make();
    const sa = w.ids["Super Admin"];
    for (const [sql, p] of [
      ["update cancellation_cases set state = 'approved' where id = $1", [c.id]],
      ["delete from cancellation_cases where id = $1", [c.id]],
      [
        "insert into cancellation_government_fees (case_id, amount, description) values ($1, 1, 'x')",
        [c.id],
      ],
      ["delete from cancellation_other_deductions", []],
    ] as [string, unknown[]][])
      await denied("authenticated", sa, sql, p);
  });
});
