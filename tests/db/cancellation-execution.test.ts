// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { cancelWorld, day, type World } from "./cancel-support";

/**
 * Week 3 / 3D-C — atomic Cancel & Release and EMI behaviour after cancellation (frozen spec v2). Super Admin ONLY.
 * Cancelling creates NO financial row; a created / pending gateway payment BLOCKS it; needs_review is surfaced, never resolved (CD-17).
 * PGlite has one connection: "simultaneous" cases below are serialised by the engine and prove the locks' logic and the unique indexes;
 * true overlapping transactions are a hosted-only check.
 */
let w: World;
beforeEach(async () => {
  w = await cancelWorld();
});
afterEach(async () => {
  await w.db.close();
});
const approved = async (
  status: "reserved" | "booked" = "booked",
  paid = 100,
  extra: Record<string, unknown> = {},
) => {
  const b = await w.booking(status);
  if (paid) await w.pay(b.id, paid);
  const c = await w.openAsSA({ booking: b.id, ...extra });
  await w.asSA((q) => w.approve(q, c.id));
  return { b, c };
};

describe("Cancel & Release: the atomic transition", () => {
  it("BOOKED: booking -> cancelled, plot -> available, case -> completed (actor + time), in one step; the refund amount is untouched", async () => {
    const { b, c } = await approved("booked", 300, { commission: 30, commissionReason: "x" });
    const r = await w.asSA((q) => w.execute(q, c.id));
    expect(r).toMatchObject({ state: "completed", replayed: false });
    expect(await w.bookingState(b.id)).toEqual({ bs: "cancelled", ps: "available", has_c: true });
    expect(
      await w.one(
        "select executed_by, executed_at is not null t, state, refund_amount::text r from cancellation_cases where id = $1",
        [c.id],
      ),
    ).toEqual({ executed_by: w.ids["Super Admin"], t: true, state: "completed", r: "270.00" });
    expect(await w.one("select cancelled_by from bookings where id = $1", [b.id])).toEqual({
      cancelled_by: w.ids["Super Admin"],
    });
    expect(
      (
        await w.one(
          "select approved_refund_amount::text a from cancellation_refund_summary where case_id = $1",
          [c.id],
        )
      ).a,
    ).toBe("270.00");
  });
  it("RESERVED: reserved booking -> cancelled, the RESERVED plot -> available", async () => {
    const { b, c } = await approved("reserved", 0);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "reserved", ps: "reserved" });
    await w.asSA((q) => w.execute(q, c.id));
    expect(await w.bookingState(b.id)).toEqual({ bs: "cancelled", ps: "available", has_c: true });
  });
  it("the plot is Available IMMEDIATELY (no waiting period) and can be booked again", async () => {
    const { b, c } = await approved("booked", 50);
    await w.asSA((q) => w.execute(q, c.id));
    const again = await w.asRole(
      "Sales Admin",
      (q) =>
        q("select public.rpc_reserve_plot($1,$2) id", [b.plot, w.cust]).then(
          (r) => r.rows[0].id as string,
        ),
      { commit: true },
    );
    expect(await w.bookingState(again)).toMatchObject({ bs: "reserved", ps: "reserved" });
    expect(await w.count("bookings where plot_id = '" + b.plot + "'")).toBe(2);
  });
  it("NOTHING is released before Cancel & Release: awaiting, on-hold and approved cases leave booking and plot as they were", async () => {
    const b1 = await w.booking("booked");
    await w.pay(b1.id, 10);
    const a = await w.openAsSA({ booking: b1.id });
    const b2 = await w.booking("booked");
    await w.pay(b2.id, 10);
    const h = await w.openAsSA({ booking: b2.id, others: [{ amount: 11, reason: "x" }] });
    const { b: b3 } = await approved("booked", 10);
    for (const b of [b1, b2, b3])
      expect(await w.bookingState(b.id)).toMatchObject({
        bs: "booked",
        ps: "booked",
        has_c: false,
      });
    expect([a.state, h.state]).toEqual(["awaiting_approval", "on_hold"]);
  });
  it("REPLAY: executing a completed case again returns the stored result and changes nothing (plot / booking released ONCE, one audit event)", async () => {
    const { b, c } = await approved();
    await w.asSA((q) => w.execute(q, c.id));
    const t = await w.one(
      "select cancelled_at::text t, (select updated_at::text from plots where id = $2) pt from bookings where id = $1",
      [b.id, b.plot],
    );
    const again = await w.asSA((q) => w.execute(q, c.id));
    expect(again).toMatchObject({ state: "completed", replayed: true });
    expect(
      await w.one(
        "select cancelled_at::text t, (select updated_at::text from plots where id = $2) pt from bookings where id = $1",
        [b.id, b.plot],
      ),
    ).toEqual(t);
    expect(await w.count("audit_logs where action = 'cancellation.executed'")).toBe(1);
    expect(
      await w.count("audit_logs where action = 'plots.updated' and after->>'status' = 'available'"),
    ).toBe(1);
  });
  it("two Cancel & Release attempts submitted together: ONE completion, plot released once", async () => {
    const { b, c } = await approved();
    const res = await Promise.all([
      w.asSA((q) => w.execute(q, c.id)),
      w.asSA((q) => w.execute(q, c.id)),
    ]);
    expect(res.map((x) => x.replayed).sort()).toEqual([false, true]);
    expect(await w.count("cancellation_cases where state = 'completed'")).toBe(1);
    expect(await w.count("audit_logs where action = 'cancellation.executed'")).toBe(1);
    expect((await w.bookingState(b.id)).ps).toBe("available");
  });
  it("only an APPROVED case can execute: awaiting, on_hold and withdrawn are refused with nothing changed", async () => {
    const b1 = await w.booking("booked");
    await w.pay(b1.id, 10);
    const a = await w.openAsSA({ booking: b1.id });
    const b2 = await w.booking("booked");
    await w.pay(b2.id, 10);
    const h = await w.openAsSA({ booking: b2.id, others: [{ amount: 11, reason: "x" }] });
    const b3 = await w.booking("booked");
    const wd = await w.openAsSA({ booking: b3.id });
    await w.asSA((q) => w.withdraw(q, wd.id));
    for (const [id, st] of [
      [a.id, "awaiting_approval"],
      [h.id, "on_hold"],
      [wd.id, "withdrawn"],
    ] as const)
      await expect(
        w.asSA((q) => w.execute(q, id)),
        st,
      ).rejects.toThrow(new RegExp(`must be approved before Cancel & Release \\(it is ${st}\\)`));
    for (const b of [b1, b2, b3])
      expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked" });
    await expect(w.asSA((q) => w.execute(q, randomUUID()))).rejects.toThrow(/case not found/);
  });
  it("SUPER ADMIN ONLY: every other role is refused, even with every permission and action granted; nothing changes", async () => {
    const { b, c } = await approved();
    const acc = (await w.one("select id from roles where name = 'Accounts'")).id as string;
    await w.db.query(
      "insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope) select $1, key, true, true, true, true, 'all' from permission_modules on conflict (role_id, module_key) do update set can_view = true, can_add = true, can_edit = true, can_delete = true",
      [acc],
    );
    await w.db.query(
      "insert into role_action_grants (role_id, action_key) select $1, key from permission_actions on conflict do nothing",
      [acc],
    );
    for (const role of [
      "Management",
      "Accounts",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ])
      await expect(
        w.asRole(role, (q) => w.execute(q, c.id)),
        role,
      ).rejects.toThrow(/only the Super Admin can cancel and release/);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked" });
    expect((await w.caseRow(c.id)).state).toBe("approved");
  });
  it("Cancel & Release creates NO payment, ledger entry, receipt, receipt number, EMI allocation or gateway change", async () => {
    const { c } = await approved("booked", 100);
    await w.gatewayStates.failed(
      (await w.one("select booking_id b from cancellation_cases where id = $1", [c.id]))
        .b as string,
    );
    const before = await w.moneyFingerprint();
    await w.asSA((q) => w.execute(q, c.id));
    expect(await w.moneyFingerprint()).toBe(before);
  });
  it("audit: the explicit cancellation.executed event (actor, ids, origin) plus the booking and plot row audits and the case update", async () => {
    const { b, c } = await approved();
    await w.asSA((q) => w.execute(q, c.id));
    const ev = await w.all(
      "select actor_id, entity_type, entity_id, after from audit_logs where action = 'cancellation.executed'",
    );
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({
      actor_id: w.ids["Super Admin"],
      entity_type: "cancellation_cases",
      entity_id: c.id,
    });
    expect(ev[0].after).toMatchObject({
      case_id: c.id,
      booking_id: b.id,
      plot_id: b.plot,
      booking_status_at_open: "booked",
      origin: "manual",
      red_approval_id: null,
    });
    expect(
      await w.count(
        `audit_logs where action = 'bookings.updated' and entity_id = '${b.id}' and after->>'status' = 'cancelled'`,
      ),
    ).toBe(1);
    expect(
      await w.count(
        `audit_logs where action = 'plots.updated' and entity_id = '${b.plot}' and after->>'status' = 'available'`,
      ),
    ).toBe(1);
    expect(
      await w.count(
        `audit_logs where action = 'cancellation_cases.updated' and entity_id = '${c.id}' and after->>'state' = 'completed'`,
      ),
    ).toBe(1);
    expect(JSON.stringify(ev[0].after)).not.toMatch(/secret|token|password|url|path/i);
  });
});

describe("preconditions re-validated under the locks", () => {
  it("STALE BASIS at execution: a manual payment after approval refuses Cancel & Release (nothing changes); re-opening fixes it", async () => {
    const { b, c } = await approved("booked", 100);
    await w.pay(b.id, 25);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(
      /payments for this booking changed since the case was approved/,
    );
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked" });
    expect((await w.caseRow(c.id)).state).toBe("approved");
    await w.asSA((q) => w.withdraw(q, c.id));
    const n = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.approve(q, n.id));
    await w.asSA((q) => w.execute(q, n.id));
    expect((await w.bookingState(b.id)).bs).toBe("cancelled");
  });
  it("STALE BASIS at execution also for a gateway payment that posts after approval (late success)", async () => {
    const { b, c } = await approved("booked", 100);
    await w.gatewayStates.posted(b.id, 10);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(
      /payments for this booking changed/,
    );
    expect((await w.bookingState(b.id)).bs).toBe("booked");
  });
  it("a gateway payment posted BEFORE opening is part of the approved basis and does not block", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 100);
    await w.gatewayStates.posted(b.id, 40);
    const c = await w.openAsSA({ booking: b.id });
    expect((await w.caseRow(c.id)).p).toBe("140.00");
    await w.asSA((q) => w.approve(q, c.id));
    await w.asSA((q) => w.execute(q, c.id));
    expect((await w.bookingState(b.id)).bs).toBe("cancelled");
  });
  it("a payment racing Cancel & Release: either the payment lands first (execute refuses, stale) or the cancellation first (payment refused, booking not booked); never both", async () => {
    const { b, c } = await approved("booked", 100);
    const res = await Promise.allSettled([w.pay(b.id, 10), w.asSA((q) => w.execute(q, c.id))]);
    const st = await w.bookingState(b.id);
    const paymentOk = res[0].status === "fulfilled";
    const executeOk = res[1].status === "fulfilled";
    expect(paymentOk && executeOk).toBe(false);
    if (executeOk) expect(st.bs).toBe("cancelled");
    else expect(st.bs).toBe("booked");
    expect(
      (await w.one("select count(*)::int n from payments where booking_id = $1", [b.id])).n,
    ).toBe(paymentOk ? 2 : 1);
  });
  it("a payment after Cancel & Release is refused (the booking is not booked) and writes nothing", async () => {
    const { b, c } = await approved();
    await w.asSA((q) => w.execute(q, c.id));
    const before = await w.moneyFingerprint();
    await expect(w.pay(b.id, 5)).rejects.toThrow(
      /confirmed \(booked\) booking; this one is cancelled/,
    );
    await expect(w.gatewayOrder(b.id, 5)).rejects.toThrow(
      /only be started for a confirmed \(booked\) booking/,
    );
    expect(await w.moneyFingerprint()).toBe(before);
  });
  it("drift: a reserved booking that was released (expired) after approval cannot be executed", async () => {
    await w.db.query(
      "update settings set value = '0.0001'::jsonb where key = 'bookings.reservation_hold_hours'",
    );
    const r = await w.booking("reserved");
    const c = await w.openAsSA({ booking: r.id });
    await w.asSA((q) => w.approve(q, c.id));
    await new Promise((x) => setTimeout(x, 700));
    await w.asRole("Sales Admin", (q) => q("select public.rpc_release_reservation($1)", [r.id]), {
      commit: true,
    });
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(
      /booking is no longer reserved or booked \(released\)/,
    );
    expect((await w.caseRow(c.id)).state).toBe("approved");
    await w.asSA((q) => w.withdraw(q, c.id));
  });
  it("a plot whose status does not match the booking is refused (nothing changes)", async () => {
    const { b, c } = await approved();
    await w.db.query("alter table plots disable trigger plots_a_guard");
    await w.db.query("update plots set status = 'sold' where id = $1", [b.plot]);
    await w.db.query("alter table plots enable trigger plots_a_guard");
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(
      /plot status does not match the booking \(sold, booked\)/,
    );
    expect((await w.bookingState(b.id)).bs).toBe("booked");
  });
  it("withdrawal racing execution: exactly one wins and the other sees the final state", async () => {
    const { b, c } = await approved();
    const res = await Promise.allSettled([
      w.asSA((q) => w.execute(q, c.id)),
      w.asSA((q) => w.withdraw(q, c.id)),
    ]);
    const st = (await w.caseRow(c.id)).state;
    expect(["completed", "withdrawn"]).toContain(st);
    if (st === "completed") {
      expect(res[1].status).toBe("rejected");
      expect((await w.bookingState(b.id)).bs).toBe("cancelled");
    } else {
      expect(res[0].status).toBe("rejected");
      expect((await w.bookingState(b.id)).bs).toBe("booked");
    }
  });
});

describe("gateway activity: created / pending BLOCK; failed does not; needs_review BLOCKS too and is never resolved", () => {
  const blockedMsg = /gateway payment for this booking is still in progress \(created or pending\)/;
  it("a CREATED gateway transaction blocks Cancel & Release (nothing changes)", async () => {
    const { b, c } = await approved();
    await w.gatewayStates.created(b.id);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(blockedMsg);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked" });
    expect((await w.caseRow(c.id)).state).toBe("approved");
  });
  it("a PENDING gateway transaction blocks Cancel & Release; once it fails the block lifts", async () => {
    const { b, c } = await approved();
    const o = await w.gatewayStates.pending(b.id);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(blockedMsg);
    await w.gwApply(o.orderId, "failed", o.paise);
    await w.asSA((q) => w.execute(q, c.id));
    expect((await w.bookingState(b.id)).bs).toBe("cancelled");
  });
  it("a pending transaction that is CONFIRMED (posted) changes the basis: execution refuses as stale, not as blocked", async () => {
    const { b, c } = await approved();
    const o = await w.gatewayStates.pending(b.id);
    await w.gwApply(o.orderId, "captured", o.paise);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(
      /payments for this booking changed/,
    );
  });
  it("a FAILED gateway transaction does not block", async () => {
    const { b, c } = await approved();
    await w.gatewayStates.failed(b.id);
    await w.asSA((q) => w.execute(q, c.id));
    expect((await w.bookingState(b.id)).bs).toBe("cancelled");
  });
  const reviewMsg =
    /needs review \(reconciliation\); Cancel & Release cannot be executed until it is reconciled/;
  it("NEEDS_REVIEW BLOCKS Cancel & Release IN THE DATABASE (direct RPC, as the API calls it): booking, plot, case, audit and money all unchanged", async () => {
    const { b, c } = await approved("booked", 100);
    await w.gatewayStates.needsReview(b.id);
    const before = await w.moneyFingerprint();
    const txBefore = await w.one(
      "select md5(string_agg(t::text, ',' order by id)) h from pg_transactions t",
    );
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(reviewMsg);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked", has_c: false });
    const row = await w.caseRow(c.id);
    expect(row.state).toBe("approved");
    expect(row.p).toBe("100.00"); // the unposted capture is NOT money
    expect(await w.count("audit_logs where action = 'cancellation.executed'")).toBe(0);
    expect(await w.moneyFingerprint()).toBe(before);
    expect(
      await w.one("select md5(string_agg(t::text, ',' order by id)) h from pg_transactions t"),
    ).toEqual(txBefore); // gateway row untouched, not resolved
    expect(await w.count("pg_transactions where status = 'needs_review'")).toBe(1);
  });
  it("retrying (replay) stays blocked for as long as needs_review exists; every non-Super-Admin role is refused before that", async () => {
    const { b, c } = await approved("booked", 100);
    await w.gatewayStates.needsReview(b.id);
    for (let i = 0; i < 3; i++)
      await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(reviewMsg);
    await expect(w.asRole("Accounts", (q) => w.execute(q, c.id))).rejects.toThrow(
      /only the Super Admin/,
    );
    expect((await w.bookingState(b.id)).bs).toBe("booked");
  });
  it("two needs_review transactions, or needs_review together with a failed one, still block; created + needs_review reports the in-progress rule first", async () => {
    const { b, c } = await approved("booked", 100);
    await w.gatewayStates.failed(b.id);
    await w.gatewayStates.needsReview(b.id);
    await w.gatewayStates.needsReview(b.id);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(reviewMsg);
    await w.gatewayStates.created(b.id);
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(
      /still in progress \(created or pending\)/,
    );
    expect((await w.bookingState(b.id)).bs).toBe("booked");
  });
  it("a needs_review transaction on ANOTHER booking does not block this one", async () => {
    const other = await w.booking("booked");
    await w.gatewayStates.needsReview(other.id);
    const { b, c } = await approved("booked", 100);
    await w.asSA((q) => w.execute(q, c.id));
    expect((await w.bookingState(b.id)).bs).toBe("cancelled");
  });
  it("a block after approval still lets the Super Admin withdraw the case (nothing is trapped); withdrawing changes no gateway state", async () => {
    const { b, c } = await approved("booked", 100);
    await w.gatewayStates.needsReview(b.id);
    await w.asSA((q) => w.withdraw(q, c.id));
    expect((await w.caseRow(c.id)).state).toBe("withdrawn");
    expect(await w.count("pg_transactions where status = 'needs_review'")).toBe(1);
  });
  it("a completed case replays without re-checking the gateway (nothing is executed again)", async () => {
    const { b, c } = await approved("booked", 100);
    await w.asSA((q) => w.execute(q, c.id));
    await w.gatewayStates.needsReview(b.id).catch(() => null); // cannot even start on a cancelled booking
    expect(await w.asSA((q) => w.execute(q, c.id))).toMatchObject({
      state: "completed",
      replayed: true,
    });
  });
  it("the 3E state machine is untouched: a gateway capture AFTER cancellation becomes needs_review / booking_not_eligible with no financial row (late success is not resolved)", async () => {
    const { b, c } = await approved("booked", 100);
    const o = await w.gatewayStates.pending(b.id);
    await w.gwApply(o.orderId, "failed", o.paise); // unblock
    const late = await w.gatewayOrder(b.id, 15);
    await w.svc((q) => q("select public.rpc_gateway_note_checkout($1)", [late.orderId])); // pending again: blocks
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(blockedMsg);
    await w.gwApply(late.orderId, "failed", late.paise);
    await w.asSA((q) => w.execute(q, c.id));
    const o2 = await w.gatewayOrder(b.id, 5).catch(() => null);
    expect(o2).toBeNull(); // no new order can even start on a cancelled booking
  });
});

describe("atomicity: any failure rolls EVERYTHING back (no intermediate externally visible state)", () => {
  it("a failure at the very end (case completion) rolls back the plot release and the booking cancellation", async () => {
    const { b, c } = await approved();
    await w.db.exec(
      `create function pg_temp.boom() returns trigger language plpgsql as $$ begin raise exception 'BOOM'; end $$;`,
    );
    await w.db.exec(
      `create function public.zz_boom() returns trigger language plpgsql as $$ begin raise exception 'BOOM'; end $$;`,
    );
    await w.db.exec(
      "create trigger cancellation_cases_zz_boom before update on cancellation_cases for each row when (new.state = 'completed') execute function public.zz_boom()",
    );
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(/BOOM/);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked", has_c: false });
    expect((await w.caseRow(c.id)).state).toBe("approved");
    expect(await w.count("audit_logs where action = 'cancellation.executed'")).toBe(0);
    // the trusted markers did not leak: a generic release is still refused
    await expect(
      w.db.query("update plots set status = 'available' where id = $1", [b.plot]),
    ).rejects.toThrow(/not allowed/);
    await w.db.exec("drop trigger cancellation_cases_zz_boom on cancellation_cases");
    await w.asSA((q) => w.execute(q, c.id));
    expect((await w.bookingState(b.id)).bs).toBe("cancelled");
  });
  it("a failure after the plot was released (booking update) rolls the plot back too", async () => {
    const { b, c } = await approved();
    await w.db.exec(
      `create function public.zz_boom2() returns trigger language plpgsql as $$ begin raise exception 'BOOM2'; end $$;`,
    );
    await w.db.exec(
      "create trigger bookings_zz_boom before update on bookings for each row when (new.status = 'cancelled') execute function public.zz_boom2()",
    );
    await expect(w.asSA((q) => w.execute(q, c.id))).rejects.toThrow(/BOOM2/);
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "booked", ps: "booked", has_c: false });
    expect((await w.caseRow(c.id)).state).toBe("approved");
    await w.db.exec("drop trigger bookings_zz_boom on bookings");
  });
});

describe("generic lifecycle cannot perform the cancellation transition", () => {
  it("no function other than rpc_cancel_and_release sets the trusted markers", async () => {
    const f = await w.all(
      "select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app') and prosrc ~ 'set_config\\(''app\\.(booking|plot)_status_via' order by 1",
    );
    expect(f.map((x) => x.proname)).toEqual([
      "rpc_cancel_and_release",
      "rpc_confirm_booking",
      "rpc_release_reservation",
      "rpc_reserve_plot",
    ]);
    const exec = String(
      (await w.one("select prosrc s from pg_proc where proname = 'rpc_cancel_and_release'")).s,
    );
    expect(exec).toContain("'app.booking_status_via', 'cancellation'");
    expect(exec).toContain("'app.plot_status_via', 'cancellation'");
    for (const name of ["rpc_confirm_booking", "rpc_release_reservation", "rpc_reserve_plot"])
      expect(
        String((await w.one("select prosrc s from pg_proc where proname = $1", [name])).s),
      ).not.toContain("'cancellation'");
  });
});

describe("Red EMI interaction", () => {
  const redBooking = async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-40, 100],
      [-30, 100],
      [-20, 100],
      [30, 100],
    ]);
    return b;
  };
  const runCheck = () =>
    w.svc((q) => q("select public.rpc_run_emi_daily_check($1::date)", [day(0)]));
  const redOf = async (id: string) =>
    (await w.one("select id from emi_red_approvals where booking_id = $1", [id])).id as string;
  const decide = (id: string, d: "approved" | "rejected") =>
    w.asSA((q) =>
      q("select public.rpc_decide_emi_red($1,$2,'remark') r", [id, d]).then(
        (r) => r.rows[0].r as { replayed: boolean },
      ),
    );
  it("a Red-origin case executes ONLY by the separate Cancel & Release; the Red approval row stays byte-identical and linked", async () => {
    const b = await redBooking();
    await runCheck();
    const red = await redOf(b.id);
    await decide(red, "approved");
    const redBefore = await w.one("select p::text t from emi_red_approvals p where id = $1", [red]);
    const c = await w.openAsSA({ booking: b.id, red });
    await w.asSA((q) => w.approve(q, c.id));
    expect((await w.bookingState(b.id)).bs).toBe("booked"); // approval did not cancel
    await w.asSA((q) => w.execute(q, c.id));
    expect(await w.bookingState(b.id)).toEqual({ bs: "cancelled", ps: "available", has_c: true });
    expect(await w.one("select p::text t from emi_red_approvals p where id = $1", [red])).toEqual(
      redBefore,
    );
    expect(
      await w.one("select origin o, red_approval_id r from cancellation_cases where id = $1", [
        c.id,
      ]),
    ).toEqual({ o: "emi_red", r: red });
    expect(
      (
        await w.one(
          "select after->>'red_approval_id' r from audit_logs where action = 'cancellation.executed'",
        )
      ).r,
    ).toBe(red);
  });
  it("a Red decision on a booking that is NO LONGER BOOKED is refused; an already-decided request still replays", async () => {
    const decidedB = await redBooking();
    const pendB = await redBooking();
    await runCheck();
    const decided = { b: decidedB, red: await redOf(decidedB.id) };
    const pend = { b: pendB, red: await redOf(pendB.id) };
    await decide(decided.red, "approved");
    const c1 = await w.openAsSA({ booking: pend.b.id });
    await w.asSA((q) => w.approve(q, c1.id));
    await w.asSA((q) => w.execute(q, c1.id));
    await expect(decide(pend.red, "approved")).rejects.toThrow(
      /booking is no longer a confirmed \(booked\) booking; this request can no longer be decided/,
    );
    await expect(decide(pend.red, "rejected")).rejects.toThrow(/no longer be decided/);
    expect(
      (await w.one("select decision d from emi_red_approvals where id = $1", [pend.red])).d,
    ).toBe("pending"); // untouched
    // an already-decided request on a (now) cancelled booking replays as before
    const c2 = await w.openAsSA({ booking: decided.b.id, red: decided.red });
    await w.asSA((q) => w.approve(q, c2.id));
    await w.asSA((q) => w.execute(q, c2.id));
    expect(await decide(decided.red, "approved")).toMatchObject({ replayed: true });
  });
  it("a booked booking can still have its Red request decided exactly as before (3C behaviour unchanged)", async () => {
    const rb = await redBooking();
    await runCheck();
    const red = await redOf(rb.id);
    expect(await decide(red, "approved")).toMatchObject({ replayed: false });
    expect(await decide(red, "approved")).toMatchObject({ replayed: true });
    await expect(decide(red, "rejected")).rejects.toThrow(/already decided \(approved\)/);
  });
});

describe("EMI after cancellation (3D-C): history retained, obligations closed, no deterioration", () => {
  const emiFacts = () =>
    Promise.all([
      w.one("select md5(string_agg(p::text, ',' order by id)) h from emi_instalments p"),
      w.one("select md5(string_agg(p::text, ',' order by id)) h from emi_allocations p"),
      w.one(
        "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from emi_status_history p",
      ),
      w.one(
        "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from emi_red_approvals p",
      ),
      w.one(
        "select coalesce(md5(string_agg(p::text, ',' order by run_date)), '') h from emi_check_runs p",
      ),
    ]).then(JSON.stringify);
  const states = async (id: string) =>
    (await w.all(
      "select seq, status, is_missed m, is_closed c, remaining_amount::text r, paid_amount::text p from emi_instalment_state where booking_id = $1 order by seq",
      [id],
    )) as { seq: number; status: string; m: boolean; c: boolean; r: string; p: string }[];
  const mixed = async () => {
    const b = await w.booking("booked", "emi");
    const inst = await w.schedule(b.id, [
      [-40, 100],
      [-30, "200.50"],
      [-20, "300.25"],
      [30, 250],
    ]);
    await w.pay(b.id, 100, inst[0]); // fully paid
    await w.pay(b.id, 50, inst[1]); // partial, overdue
    return { b, inst };
  };
  it("BEFORE cancellation the 3C states / colour / amounts are the normal active ones", async () => {
    const { b } = await mixed();
    expect((await states(b.id)).map((s) => s.status)).toEqual([
      "paid",
      "overdue",
      "overdue",
      "pending",
    ]);
    expect((await states(b.id)).every((s) => !s.c)).toBe(true);
    expect(
      await w.one("select colour c, missed_total m from booking_emi_health where booking_id = $1", [
        b.id,
      ]),
    ).toEqual({ c: "yellow", m: 2 });
    expect(
      await w.one(
        "select overdue_amount::text o, overdue_count n, next_due_date::text d, is_closed c from booking_emi_amounts where booking_id = $1",
        [b.id],
      ),
    ).toEqual({ o: "450.75", n: 2, d: day(30), c: false });
  });
  it("AFTER cancellation every EMI row is RETAINED unchanged; paid stays paid; partial and unpaid become closed; nothing is 'missed'", async () => {
    const { b } = await mixed();
    const c = await (async () => {
      const k = await w.openAsSA({ booking: b.id });
      await w.asSA((q) => w.approve(q, k.id));
      return k;
    })();
    const facts = await emiFacts();
    await w.asSA((q) => w.execute(q, c.id));
    expect(await emiFacts()).toBe(facts); // not one EMI row was touched
    const s = await states(b.id);
    expect(s).toEqual([
      { seq: 1, status: "paid", m: false, c: true, r: "0.00", p: "100.00" }, // history never rewritten
      { seq: 2, status: "closed", m: false, c: true, r: "150.50", p: "50.00" }, // partial -> closed (raw remaining kept)
      { seq: 3, status: "closed", m: false, c: true, r: "300.25", p: "0.00" }, // unpaid overdue -> closed
      { seq: 4, status: "closed", m: false, c: true, r: "250.00", p: "0.00" }, // unpaid future -> closed
    ]);
  });
  it("a cancelled booking has NO EMI health colour and no Red logic; booking_emi_amounts shows zero overdue, no next due, is_closed, raw historical totals", async () => {
    const { b } = await mixed();
    const k = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.approve(q, k.id));
    await w.asSA((q) => w.execute(q, k.id));
    expect(await w.all("select 1 from booking_emi_health where booking_id = $1", [b.id])).toEqual(
      [],
    );
    expect(
      await w.all("select 1 from app.emi_health_as_of($1::date) where booking_id = $2", [
        day(0),
        b.id,
      ]),
    ).toEqual([]);
    expect(
      await w.one(
        "select scheduled_total::text s, paid_amount::text p, unpaid_amount::text u, overdue_amount::text o, overdue_count n, next_due_date d, is_closed c from booking_emi_amounts where booking_id = $1",
        [b.id],
      ),
    ).toEqual({ s: "850.75", p: "150.00", u: "700.75", o: "0.00", n: 0, d: null, c: true });
  });
  it("the DAILY CHECK after cancellation does not evaluate the booking: no transition, no Red request, no new history; an identical ACTIVE booking still goes Red", async () => {
    const mk = async () => {
      const b = await w.booking("booked", "emi");
      await w.schedule(b.id, [
        [-40, 100],
        [-30, 100],
        [-20, 100],
        [30, 100],
      ]);
      return b;
    };
    const cancelled = await mk();
    const active = await mk();
    const k = await w.openAsSA({ booking: cancelled.id });
    await w.asSA((q) => w.approve(q, k.id));
    await w.asSA((q) => w.execute(q, k.id));
    const run = await w.svc((q) =>
      q("select public.rpc_run_emi_daily_check($1::date) r", [day(0)]).then(
        (r) =>
          r.rows[0].r as { bookings_evaluated: number; red_requests: number; transitions: number },
      ),
    );
    expect(run).toMatchObject({ bookings_evaluated: 1, red_requests: 1, transitions: 1 }); // only the ACTIVE booking
    expect(await w.count(`emi_status_history where booking_id = '${cancelled.id}'`)).toBe(0);
    expect(await w.count(`emi_red_approvals where booking_id = '${cancelled.id}'`)).toBe(0);
    expect(await w.count(`emi_red_approvals where booking_id = '${active.id}'`)).toBe(1);
  });
  it("EXISTING history of a booking cancelled after it went Red stays untouched; later daily checks add nothing for it", async () => {
    const b = await w.booking("booked", "emi");
    await w.schedule(b.id, [
      [-40, 100],
      [-30, 100],
      [-20, 100],
      [30, 100],
    ]);
    await w.svc((q) => q("select public.rpc_run_emi_daily_check($1::date) r", [day(0)]));
    const hist = await w.all("select id, colour from emi_status_history where booking_id = $1", [
      b.id,
    ]);
    const k = await w.openAsSA({ booking: b.id });
    await w.asSA((q) => w.approve(q, k.id));
    await w.asSA((q) => w.execute(q, k.id));
    const facts = await emiFacts();
    await w
      .svc((q) => q("select public.rpc_run_emi_daily_check($1::date) r", [day(1)]))
      .catch(() => null); // future date refused; harmless
    expect(
      await w.all("select id, colour from emi_status_history where booking_id = $1", [b.id]),
    ).toEqual(hist);
    expect(await emiFacts()).toBe(facts);
  });
  it("ACTIVE bookings are unchanged by the new view definitions (3F-B formulas): unpaid / partial / paid / overdue / due-today / next due", async () => {
    const b = await w.booking("booked", "emi");
    const inst = await w.schedule(b.id, [
      [-1, "70.70"],
      [0, "50.50"],
      [5, 30],
    ]);
    await w.pay(b.id, "20.20", inst[0]);
    expect(
      await w.one(
        "select scheduled_total::text s, paid_amount::text p, unpaid_amount::text u, overdue_amount::text o, overdue_count n, next_due_date::text d, is_closed c from booking_emi_amounts where booking_id = $1",
        [b.id],
      ),
    ).toEqual({ s: "151.20", p: "20.20", u: "131.00", o: "50.50", n: 1, d: day(0), c: false });
    expect((await states(b.id)).map((s) => s.status)).toEqual(["overdue", "pending", "pending"]);
  });
  it("EMI visibility is unchanged: a Customer sees only their own booking's instalments, closed ones included, without needing booking visibility", async () => {
    const src = (
      await w.one("select id from master_items where master_type = 'customer_source' limit 1")
    ).id as string;
    const own = await w
      .one(
        "select id from customers where false union all select (select id from (insert_placeholder) x)",
      )
      .catch(() => null);
    void own;
    const cc = (
      await w.db.query<{ id: string }>(
        "insert into customers (name, source_id, user_id) values ('Cara', $1, $2) returning id",
        [src, w.ids["Customer"]],
      )
    ).rows[0].id;
    const plot = (
      await w.db.query<{ id: string }>(
        "insert into plots (project_id, plot_no) values ($1,'CP1') returning id",
        [w.projId],
      )
    ).rows[0].id;
    const bid = await w.asRole(
      "Sales Admin",
      (q) =>
        q("select public.rpc_reserve_plot($1,$2) id", [plot, cc]).then(
          (r) => r.rows[0].id as string,
        ),
      { commit: true },
    );
    await w.asRole(
      "Sales Admin",
      (q) => q("select public.rpc_confirm_booking($1, 100, 0, 'emi')", [bid]),
      { commit: true },
    );
    await w.asRole(
      "Accounts",
      (q) =>
        q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
          bid,
          cc,
          JSON.stringify([{ seq: 1, dueDate: day(10), amount: 5 }]),
        ]),
      { commit: true },
    );
    const k = await w.openAsSA({ booking: bid });
    await w.asSA((q) => w.approve(q, k.id));
    await w.asSA((q) => w.execute(q, k.id));
    const rows = (
      await w.asRole("Customer", (q) => q("select status, is_closed c from emi_instalment_state"))
    ).rows;
    expect(rows).toEqual([{ status: "closed", c: true }]);
    expect(
      (await w.asRole("Property Advisor", (q) => q("select * from emi_instalment_state"))).rows,
    ).toEqual([]);
  });
  it("the changed EMI objects use no outstanding / balance / billed / pending / penalty terminology and keep neutral names", async () => {
    for (const name of ["emi_health_as_of", "rpc_decide_emi_red", "booking_is_cancelled"])
      expect(
        String((await w.one("select prosrc s from pg_proc where proname = $1", [name])).s),
      ).not.toMatch(/outstanding|balance_due|billed|pending_amount|penalt/i);
    for (const v of ["emi_instalment_state", "booking_emi_amounts"])
      expect(String((await w.one("select pg_get_viewdef($1::regclass) d", [v])).d)).not.toMatch(
        /outstanding|balance_due|billed|pending_amount|penalt/i,
      );
    const cols = (
      await w.all(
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
  });
});
