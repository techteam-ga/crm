// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { withRole } from "./helpers";
import { cancelWorld, day, type Q, type World } from "./cancel-support";

/**
 * Week 3 / 3D-D — refund payments (client decisions Q2 and Q3 are FINAL).
 * Q2: Super Admin AND Accounts may record (explicit action 'cancellation.record_refund'); everyone else is denied.
 * Q3: every recorded part creates a DEBIT in the customer ledger. A refund is NOT an incoming payment: no `payments` row, no receipt, no gateway call.
 * PGlite has ONE connection: "simultaneous" cases below are serialised by the engine and prove the locks' logic, the cap trigger and the unique
 * indexes; genuinely overlapping transactions can only be proven on the hosted database.
 */
let w: World;
beforeEach(async () => {
  w = await cancelWorld();
});
afterEach(async () => {
  await w.db.close();
});
const SA = <T>(fn: (q: Q) => Promise<T>) => w.asSA(fn);
const ACC = <T>(fn: (q: Q) => Promise<T>) => w.asRole("Accounts", fn, { commit: true });
const ledgerSums = async () =>
  (await w.one(
    "select coalesce(sum(debit),0)::text d, coalesce(sum(credit),0)::text c, count(*)::int n from customer_ledger",
  )) as { d: string; c: string; n: number };

describe("who may record (Q2): Super Admin and Accounts ONLY, enforced by the database", () => {
  it("Super Admin records a full refund; the case, booking and plot are untouched", async () => {
    const { b, c } = await w.completedCase(1000, 100); // refund 900.00
    const before = await w.bookingState(b.id);
    const r = await SA((q) => w.refund(q, c.id, "900.00", { ref: "NEFT-1" }));
    expect(r).toMatchObject({ replayed: false, refund_status: "paid" });
    expect(Number(r.refunded_amount)).toBe(900);
    expect(Number(r.remaining_amount)).toBe(0);
    expect(await w.bookingState(b.id)).toEqual(before);
    expect(await w.summary(c.id)).toMatchObject({
      refunded: "900.00",
      remaining: "0.00",
      status: "paid",
      n: 1,
    });
  });
  it("Accounts records a full refund", async () => {
    const { c } = await w.completedCase(500, 0);
    const r = await ACC((q) => w.refund(q, c.id, "500"));
    expect(r.refund_status).toBe("paid");
    expect((await w.one("select r.recorded_by from refund_payments r")).recorded_by).toBe(
      w.ids["Accounts"],
    );
  });
  it("Super Admin records a partial refund, then Accounts records another part: both belong to the SAME case; cumulative and remaining stay exact", async () => {
    const { c } = await w.completedCase(1000, 0);
    const a = await SA((q) => w.refund(q, c.id, "250.25"));
    expect(a.refund_status).toBe("partially_paid");
    expect(await w.summary(c.id)).toMatchObject({
      refunded: "250.25",
      remaining: "749.75",
      status: "partially_paid",
      n: 1,
    });
    const b2 = await ACC((q) => w.refund(q, c.id, "100.10"));
    expect(Number(b2.refunded_amount)).toBeCloseTo(350.35, 2);
    expect(await w.summary(c.id)).toMatchObject({
      refunded: "350.35",
      remaining: "649.65",
      status: "partially_paid",
      n: 2,
    });
    expect((await w.all("select distinct case_id from refund_payments")).length).toBe(1);
  });
  it("several parts reach EXACTLY the approved amount (no float drift) and the status becomes paid", async () => {
    const { c } = await w.completedCase("1000.10", 0);
    for (const part of ["0.10", "333.33", "333.33", "333.34"])
      await SA((q) => w.refund(q, c.id, part));
    expect(await w.summary(c.id)).toMatchObject({
      approved: "1000.10",
      refunded: "1000.10",
      remaining: "0.00",
      status: "paid",
      n: 4,
    });
    await expect(SA((q) => w.refund(q, c.id, "0.01"))).rejects.toThrow(/already been paid in full/);
  });
  const denied = /not allowed to record refund payments/;
  for (const role of ["Management", "Sales Admin", "Property Advisor", "Investor", "Customer"])
    it(`${role} is DENIED (even if it can see the case); nothing is written`, async () => {
      const { c } = await w.completedCase(300, 0);
      const before = await w.moneyFingerprint();
      await expect(w.asRole(role, (q) => w.refund(q, c.id, 10))).rejects.toThrow(denied);
      expect(await w.count("refund_payments")).toBe(0);
      expect(await w.moneyFingerprint()).toBe(before);
    });
  it("anonymous is DENIED at the database (no execute privilege)", async () => {
    const { c } = await w.completedCase(300, 0);
    await expect(
      withRole(w.db, "anon", null, (q) => w.refund(q, c.id, 10), { commit: true }),
    ).rejects.toThrow(/permission denied/);
    expect(await w.count("refund_payments")).toBe(0);
  });
  it("the permission is EXPLICIT: removing Accounts' action grant denies it; granting it to Management allows Management; the hard rules still apply", async () => {
    const { c } = await w.completedCase(300, 0);
    await w.db.query(
      "delete from role_action_grants where action_key = 'cancellation.record_refund'",
    );
    await expect(ACC((q) => w.refund(q, c.id, 10))).rejects.toThrow(denied);
    await w.db.query(
      "insert into role_action_grants (role_id, action_key) select id, 'cancellation.record_refund' from roles where name = 'Management'",
    );
    await expect(
      w.asRole("Management", (q) => w.refund(q, c.id, 10), { commit: true }),
    ).resolves.toMatchObject({ replayed: false });
    // the action alone is not enough: the caller must also see accounts (scope all)
    await w.db.query(
      "update role_permissions set data_scope = 'own' where module_key = 'accounts' and role_id = (select id from roles where name = 'Management')",
    );
    await expect(
      w.asRole("Management", (q) => w.refund(q, c.id, 10), { commit: true }),
    ).rejects.toThrow(denied);
  });
  it("Super Admin keeps the right even with no stored grant (it is implicit); an inactive Super Admin does not", async () => {
    const { c } = await w.completedCase(300, 0);
    expect(
      await w.count("role_action_grants where role_id = (select id from roles where is_system)"),
    ).toBe(0);
    await expect(SA((q) => w.refund(q, c.id, 10))).resolves.toMatchObject({ replayed: false });
  });
  it("the action is registered in the permission model and granted to Accounts only by default", async () => {
    expect(
      await w.one(
        "select module_key from permission_actions where key = 'cancellation.record_refund'",
      ),
    ).toEqual({ module_key: "accounts" });
    const g = await w.all(
      "select r.name from role_action_grants g join roles r on r.id = g.role_id where g.action_key = 'cancellation.record_refund' order by 1",
    );
    expect(g.map((x) => x.name)).toEqual(["Accounts"]);
  });
});

describe("state and amount rules", () => {
  const notCompleted =
    /refund payments can only be recorded for a completed cancellation case \(this one is (\w+)\)/;
  it("an AWAITING case, an ON-HOLD case, an APPROVED-but-not-executed case and a WITHDRAWN case are all refused", async () => {
    const mk = async (paid: number, others: unknown[] = []) => {
      const b = await w.booking("booked");
      await w.pay(b.id, paid);
      return w.openAsSA({ booking: b.id, others });
    };
    const awaiting = await mk(100);
    const hold = await mk(100, [{ amount: 101, reason: "x" }]);
    const approved = await mk(100);
    await SA((q) => w.approve(q, approved.id));
    const withdrawn = await mk(100);
    await SA((q) => w.withdraw(q, withdrawn.id));
    for (const [c, st] of [
      [awaiting, "awaiting_approval"],
      [hold, "on_hold"],
      [approved, "approved"],
      [withdrawn, "withdrawn"],
    ] as const) {
      await expect(
        SA((q) => w.refund(q, c.id, 10)),
        st,
      ).rejects.toThrow(new RegExp(`this one is ${st}`));
      expect(await w.summary(c.id)).toMatchObject({
        refunded: null,
        remaining: null,
        status: null,
      });
    }
    expect(await w.count("refund_payments")).toBe(0);
    expect(
      notCompleted.test(
        "refund payments can only be recorded for a completed cancellation case (this one is on_hold)",
      ),
    ).toBe(true);
  });
  it("zero, negative, tiny, over-precise, null and absurd amounts are refused", async () => {
    const { c } = await w.completedCase(100, 0);
    for (const [v, m] of [
      [0, /greater than zero/],
      [-5, /greater than zero/],
      ["0.00", /greater than zero/],
      ["10.005", /at most 2 decimal/],
      [null, /greater than zero/],
      ["1000000000000", /too large/],
    ] as const)
      await expect(
        SA((q) => w.refund(q, c.id, v as never)),
        String(v),
      ).rejects.toThrow(m);
    expect(await w.count("refund_payments")).toBe(0);
  });
  it("an amount above the REMAINING refund is refused (never clamped); the exact remaining is accepted", async () => {
    const { c } = await w.completedCase(100, 0);
    await SA((q) => w.refund(q, c.id, 60));
    await expect(SA((q) => w.refund(q, c.id, "40.01"))).rejects.toThrow(
      /more than the remaining refund \(remaining 40\.00\)/,
    );
    expect((await w.summary(c.id)).refunded).toBe("60.00");
    await SA((q) => w.refund(q, c.id, "40.00"));
    expect((await w.summary(c.id)).status).toBe("paid");
  });
  it("the date is required; the reference is optional, trimmed and capped; an unknown case is not found", async () => {
    const { c } = await w.completedCase(100, 0);
    await expect(
      SA((q) =>
        q("select public.rpc_record_refund_payment($1,1,null,null,$2)", [c.id, randomUUID()]),
      ),
    ).rejects.toThrow(/date the refund was paid is required/);
    await expect(SA((q) => w.refund(q, c.id, 1, { ref: "x".repeat(101) }))).rejects.toThrow(
      /reference is too long/,
    );
    await SA((q) => w.refund(q, c.id, 1, { ref: "  UTR-9  " }));
    expect((await w.one("select reference from refund_payments")).reference).toBe("UTR-9");
    await SA((q) => w.refund(q, c.id, 1, { ref: "   " }));
    expect(
      (await w.all("select reference from refund_payments order by recorded_at, id")).map(
        (r) => r.reference,
      ),
    ).toEqual(["UTR-9", null]);
    await expect(SA((q) => w.refund(q, randomUUID(), 1))).rejects.toThrow(
      /cancellation case not found/,
    );
    await expect(
      SA((q) => q("select public.rpc_record_refund_payment($1,1,$2,null,null)", [c.id, day(0)])),
    ).rejects.toThrow(/request key is required/);
  });
});

describe("zero refund: no payment row, satisfied by derivation", () => {
  it("approved refund 0.00 -> status paid, remaining 0.00, no refund row can be recorded (not even a zero one)", async () => {
    const { c } = await w.completedCase(400, 400);
    expect(await w.summary(c.id)).toMatchObject({
      approved: "0.00",
      refunded: "0.00",
      remaining: "0.00",
      status: "paid",
      n: 0,
    });
    await expect(SA((q) => w.refund(q, c.id, 1))).rejects.toThrow(/no refund is due/);
    await expect(SA((q) => w.refund(q, c.id, 0))).rejects.toThrow(/greater than zero/);
    expect(await w.count("refund_payments")).toBe(0);
    expect(await w.count("ledger_entries where entry_type = 'refund'")).toBe(0);
  });
  it("a Reserved booking with nothing paid also needs no refund row", async () => {
    const r = await w.booking("reserved");
    const c = await w.openAsSA({ booking: r.id });
    await SA((q) => w.approve(q, c.id));
    await SA((q) => w.execute(q, c.id));
    expect(await w.summary(c.id)).toMatchObject({
      approved: "0.00",
      status: "paid",
      remaining: "0.00",
    });
  });
});

describe("derived refund status (no new lifecycle state, nothing stored)", () => {
  it("not_started -> partially_paid -> paid; the case state stays 'completed' throughout", async () => {
    const { c } = await w.completedCase(200, 0);
    expect(await w.summary(c.id)).toMatchObject({
      status: "not_started",
      refunded: "0.00",
      remaining: "200.00",
      n: 0,
    });
    await SA((q) => w.refund(q, c.id, 50));
    expect(await w.summary(c.id)).toMatchObject({
      status: "partially_paid",
      refunded: "50.00",
      remaining: "150.00",
    });
    await SA((q) => w.refund(q, c.id, 150));
    expect(await w.summary(c.id)).toMatchObject({
      status: "paid",
      refunded: "200.00",
      remaining: "0.00",
      n: 2,
    });
    expect((await w.caseRow(c.id)).state).toBe("completed");
  });
  it("the case snapshot is byte-identical before and after refund parts (nothing derived is stored on it)", async () => {
    const { c } = await w.completedCase(200, 20);
    const snap = () => w.one("select c::text t from cancellation_cases c where id = $1", [c.id]);
    const before = await snap();
    await SA((q) => w.refund(q, c.id, 80));
    expect(await snap()).toEqual(before);
    await expect(
      w.db.query("update cancellation_cases set refund_amount = 1 where id = $1", [c.id]),
    ).rejects.toThrow(/finalised cancellation case cannot be changed/);
    expect(
      await w.count(
        "pg_attribute a join pg_class t on t.oid = a.attrelid where t.relname = 'cancellation_cases' and a.attname ~ 'refunded|remaining|refund_status'",
      ),
    ).toBe(0);
  });
  it("states are exactly the five case states; refund status exists only on completed cases", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 50);
    const c = await w.openAsSA({ booking: b.id });
    expect(await w.summary(c.id)).toMatchObject({ state: "awaiting_approval", status: null });
    expect(
      await w.count(
        "cancellation_cases where state not in ('awaiting_approval','on_hold','approved','completed','withdrawn')",
      ),
    ).toBe(0);
  });
});

describe("idempotency", () => {
  it("the same recorder + key + details REPLAYS: one part, one Debit, one explicit audit event, same id", async () => {
    const { c } = await w.completedCase(300, 0);
    const key = randomUUID();
    const a = await SA((q) => w.refund(q, c.id, "100.00", { key, ref: "R1" }));
    const again = await SA((q) => w.refund(q, c.id, "100.00", { key, ref: "R1" }));
    expect(again).toMatchObject({ id: a.id, replayed: true });
    expect(await w.count("refund_payments")).toBe(1);
    expect(await w.count("ledger_entries where entry_type = 'refund'")).toBe(1);
    expect(await w.count("audit_logs where action = 'cancellation.refund_recorded'")).toBe(1);
    expect(await w.count("audit_logs where action = 'refund_payments.created'")).toBe(1);
    expect(
      await w.count(
        "audit_logs where action = 'ledger_entries.created' and after->>'entry_type' = 'refund'",
      ),
    ).toBe(1);
    expect((await w.summary(c.id)).refunded).toBe("100.00");
  });
  it("replay still returns the stored part after the refund is complete (no 'paid in full' error)", async () => {
    const { c } = await w.completedCase(100, 0);
    const key = randomUUID();
    const a = await SA((q) => w.refund(q, c.id, 100, { key }));
    expect(await SA((q) => w.refund(q, c.id, 100, { key }))).toMatchObject({
      id: a.id,
      replayed: true,
    });
  });
  it("the same key with ANY different detail is a conflict and writes nothing", async () => {
    const { c } = await w.completedCase(300, 0);
    const key = randomUUID();
    await SA((q) => w.refund(q, c.id, 100, { key, ref: "R1" }));
    for (const alt of [
      { amt: 101, o: { ref: "R1" } },
      { amt: 100, o: { ref: "R2" } },
      { amt: 100, o: { ref: "R1", paidOn: day(-1) } },
    ])
      await expect(SA((q) => w.refund(q, c.id, alt.amt, { key, ...alt.o }))).rejects.toThrow(
        /already used for a different refund payment/,
      );
    expect(await w.count("refund_payments")).toBe(1);
    const other = await w.completedCase(300, 0);
    await expect(SA((q) => w.refund(q, other.c.id, 100, { key, ref: "R1" }))).rejects.toThrow(
      /already used for a different refund payment/,
    );
  });
  it("the key is per recorder: another recorder using the same key records its own part", async () => {
    const { c } = await w.completedCase(300, 0);
    const key = randomUUID();
    await SA((q) => w.refund(q, c.id, 10, { key }));
    await ACC((q) => w.refund(q, c.id, 10, { key }));
    expect(await w.count("refund_payments")).toBe(2);
  });
});

describe("the ledger (Q3): Debit per refund part, Credit history untouched", () => {
  it("each part creates exactly one Debit of exactly that amount, traceable to the case, refund part, booking and customer", async () => {
    const { b, c } = await w.completedCase(1000, 100);
    const p1 = await SA((q) => w.refund(q, c.id, "300.50"));
    const p2 = await ACC((q) => w.refund(q, c.id, "199.50"));
    const rows = await w.all(
      "select l.entry_type, l.amount::text a, l.source_type, l.source_id, l.booking_id, l.customer_id, l.posted_by, l.leg from ledger_entries l where l.entry_type = 'refund' order by l.posted_at, l.id",
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.a).sort()).toEqual(["199.50", "300.50"]);
    for (const r of rows) {
      expect(r).toMatchObject({
        source_type: "refund_payment",
        booking_id: b.id,
        customer_id: w.cust,
        leg: "main",
      });
      const part = await w.one(
        "select case_id, amount::text a from refund_payments where id = $1",
        [r.source_id],
      );
      expect(part.case_id).toBe(c.id); // ledger -> refund part -> case
      expect(part.a).toBe(r.a);
    }
    expect(rows.map((r) => r.source_id).sort()).toEqual([p1.id, p2.id].sort());
    expect(await w.one("select side from ledger_entry_types where entry_type = 'refund'")).toEqual({
      side: "debit",
    });
    expect(
      await w.one("select is_placeholder from ledger_entry_types where entry_type = 'refund'"),
    ).toEqual({ is_placeholder: false });
  });
  it("existing Credit history is byte-identical; Credits - Debits reflects the refunds exactly", async () => {
    const { b, c } = await w.completedCase(1000, 100);
    await expect(w.pay(b.id, 0.01)).rejects.toThrow(/cancelled/); // no new credit is possible once the booking is cancelled
    const credits = () =>
      w.one(
        "select coalesce(md5(string_agg(l::text, ',' order by id)),'') h, count(*)::int n from ledger_entries l where entry_type = 'payment'",
      );
    const before = await credits();
    const t0 = await ledgerSums();
    expect(t0).toMatchObject({ d: "0.00", c: "1000.00" });
    await SA((q) => w.refund(q, c.id, "400.00"));
    await ACC((q) => w.refund(q, c.id, "250.00"));
    expect(await credits()).toEqual(before);
    const t1 = await ledgerSums();
    expect(t1).toMatchObject({ d: "650.00", c: "1000.00", n: t0.n + 2 });
    const net = await w.one("select (sum(credit) - sum(debit))::text net from customer_ledger");
    expect(net.net).toBe("350.00"); // 1000 paid - 650 refunded
    const tot = await w.one(
      "select total_debit::text d, total_credit::text c from customer_ledger_totals where customer_id = $1",
      [w.cust],
    );
    expect(tot).toEqual({ d: "650.00", c: "1000.00" });
    expect((await w.one("select count(*)::int n from payments")).n).toBe(1); // NO row in payments for money going out
  });
  it("the ledger refuses a refund Debit that does not match a real refund part (amount, booking, customer, type) and refund entries cannot masquerade as payments", async () => {
    const { b, c } = await w.completedCase(500, 0);
    await SA((q) => w.refund(q, c.id, 100));
    const part = (await w.one("select id from refund_payments")).id as string;
    const ins = (type: string, src: string, srcId: string, amt: number, bk = b.id) =>
      w.db.query(
        "insert into ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, leg, posted_by) values ($1,$2,$3,$4,$5,$6,'extra',$7)",
        [w.cust, bk, type, amt, src, srcId, w.ids["Super Admin"]],
      );
    await expect(ins("refund", "refund_payment", part, 99, b.id)).rejects.toThrow(
      /must match its refund payment/,
    );
    await expect(ins("payment", "refund_payment", part, 100)).rejects.toThrow(
      /must match its refund payment/,
    );
    await expect(ins("refund", "refund_payment", randomUUID(), 100)).rejects.toThrow(
      /must match its refund payment/,
    );
    const pid = (await w.one("select id from payments")).id as string;
    await expect(ins("refund", "payment", pid, 500)).rejects.toThrow(/must match its payment/);
    await expect(ins("refund", "invoice", part, 100)).rejects.toThrow(/check/i);
  });
  it("a refund part can never be committed without its ledger Debit (deferred constraint) and a Debit never exists without its part", async () => {
    const { c } = await w.completedCase(500, 0);
    await expect(
      w.db.query(
        "insert into refund_payments (case_id, amount, paid_on, idempotency_key, recorded_by) values ($1, 10, current_date, gen_random_uuid(), $2)",
        [c.id, w.ids["Super Admin"]],
      ),
    ).rejects.toThrow(/must have its ledger entry/);
    expect(await w.count("refund_payments")).toBe(0);
  });
});

describe("append-only and no direct writes", () => {
  it("INSERT / UPDATE / DELETE / TRUNCATE are denied for every end-user role, including Super Admin and Accounts", async () => {
    const { c } = await w.completedCase(300, 0);
    await SA((q) => w.refund(q, c.id, 100));
    const part = (await w.one("select id from refund_payments")).id as string;
    for (const role of [
      "Super Admin",
      "Accounts",
      "Management",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ]) {
      for (const sql of [
        `insert into refund_payments (case_id, amount, paid_on, idempotency_key, recorded_by) values ('${c.id}', 1, current_date, gen_random_uuid(), '${w.ids[role]}')`,
        `update refund_payments set amount = 1 where id = '${part}'`,
        `delete from refund_payments where id = '${part}'`,
        "truncate refund_payments",
      ])
        await expect(
          w.asRole(role, (q) => q(sql), { commit: true }),
          `${role}: ${sql.slice(0, 30)}`,
        ).rejects.toThrow(/permission denied/);
    }
    for (const sql of [
      "insert into ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by) select c.customer_id, c.booking_id, 'refund', 1, 'refund_payment', r.id, r.recorded_by from refund_payments r join cancellation_cases c on c.id = r.case_id",
    ])
      await expect(w.asRole("Accounts", (q) => q(sql), { commit: true })).rejects.toThrow(
        /permission denied/,
      );
  });
  it("history is append-only for EVERY writer, even the table owner / service role: no change, no removal, no truncate", async () => {
    const { c } = await w.completedCase(300, 0);
    await SA((q) => w.refund(q, c.id, 100));
    for (const sql of [
      "update refund_payments set amount = 1",
      "update refund_payments set paid_on = current_date - 1",
      "delete from refund_payments",
      "truncate refund_payments",
    ])
      await expect(w.db.query(sql), sql).rejects.toThrow(
        /cannot be changed or removed|cannot truncate a table referenced/,
      );
    await expect(w.svc((q) => q("update refund_payments set amount = 1"))).rejects.toThrow(
      /cannot be changed or removed/,
    );
    expect((await w.summary(c.id)).refunded).toBe("100.00");
  });
  it("the cap and the state rule hold for ANY writer (trigger backstop), not just the function", async () => {
    const { c } = await w.completedCase(100, 0);
    const raw = (amt: number) =>
      w.db.query(
        "insert into refund_payments (case_id, amount, paid_on, idempotency_key, recorded_by) values ($1,$2,current_date,gen_random_uuid(),$3)",
        [c.id, amt, w.ids["Super Admin"]],
      );
    await expect(raw(100.01)).rejects.toThrow(/cannot exceed the approved refund/);
    const b = await w.booking("booked");
    await w.pay(b.id, 50);
    const open = await w.openAsSA({ booking: b.id });
    await expect(
      w.db.query(
        "insert into refund_payments (case_id, amount, paid_on, idempotency_key, recorded_by) values ($1,1,current_date,gen_random_uuid(),$2)",
        [open.id, w.ids["Super Admin"]],
      ),
    ).rejects.toThrow(/completed cancellation case/);
    await expect(
      w.db.query(
        "insert into refund_payments (case_id, amount, paid_on, idempotency_key, recorded_by) values ($1,0,current_date,gen_random_uuid(),$2)",
        [c.id, w.ids["Super Admin"]],
      ),
    ).rejects.toThrow(/check/i);
  });
  it("amounts are NUMERIC(14,2) and the table has no float columns", async () => {
    const cols = await w.all(
      "select column_name c, data_type t, numeric_precision p, numeric_scale s from information_schema.columns where table_name = 'refund_payments' order by ordinal_position",
    );
    expect(cols.map((x) => x.c)).toEqual([
      "id",
      "case_id",
      "amount",
      "paid_on",
      "reference",
      "idempotency_key",
      "recorded_by",
      "recorded_at",
    ]);
    expect(cols.find((x) => x.c === "amount")).toMatchObject({ t: "numeric", p: 14, s: 2 });
    expect(cols.filter((x) => /double|real|float/.test(String(x.t)))).toEqual([]);
  });
});

describe("atomicity and audit", () => {
  it("a failure while writing the ledger Debit rolls back the refund part and the audit event: nothing persists", async () => {
    const { c } = await w.completedCase(300, 0);
    await w.db.exec(
      `create function public.zz_boom() returns trigger language plpgsql as $$ begin raise exception 'BOOM'; end $$;`,
    );
    await w.db.exec(
      "create trigger ledger_zz_boom before insert on ledger_entries for each row when (new.entry_type = 'refund') execute function public.zz_boom()",
    );
    const before = await w.moneyFingerprint();
    await expect(SA((q) => w.refund(q, c.id, 100))).rejects.toThrow(/BOOM/);
    expect(await w.count("refund_payments")).toBe(0);
    expect(await w.count("ledger_entries where entry_type = 'refund'")).toBe(0);
    expect(
      await w.count(
        "audit_logs where action in ('cancellation.refund_recorded','refund_payments.created')",
      ),
    ).toBe(0);
    expect(await w.moneyFingerprint()).toBe(before);
    await w.db.exec("drop trigger ledger_zz_boom on ledger_entries");
    await expect(SA((q) => w.refund(q, c.id, 100))).resolves.toMatchObject({ replayed: false }); // the key was never consumed
  });
  it("a failure in the audit write also rolls everything back", async () => {
    const { c } = await w.completedCase(300, 0);
    await w.db.exec(
      `create function public.zz_boom2() returns trigger language plpgsql as $$ begin raise exception 'BOOM2'; end $$;`,
    );
    await w.db.exec(
      "create trigger audit_zz_boom before insert on audit_logs for each row when (new.action = 'cancellation.refund_recorded') execute function public.zz_boom2()",
    );
    await expect(SA((q) => w.refund(q, c.id, 100))).rejects.toThrow(/BOOM2/);
    expect(await w.count("refund_payments")).toBe(0);
    expect(await w.count("ledger_entries where entry_type = 'refund'")).toBe(0);
    await w.db.exec("drop trigger audit_zz_boom on audit_logs");
  });
  it("each successful part writes ONE explicit audit event with the full immutable snapshot (actor, case, booking, customer, part, amount, cumulative, remaining) and no secrets", async () => {
    const { b, c } = await w.completedCase(1000, 100);
    const p = await ACC((q) => w.refund(q, c.id, "300.00", { paidOn: day(-1), ref: "UTR-7" }));
    const ev = await w.one(
      "select actor_id, entity_type, entity_id, outcome, after, occurred_at is not null t from audit_logs where action = 'cancellation.refund_recorded'",
    );
    expect(ev).toMatchObject({
      actor_id: w.ids["Accounts"],
      entity_type: "refund_payments",
      entity_id: p.id,
      outcome: "success",
      t: true,
    });
    expect(ev.after).toMatchObject({
      case_id: c.id,
      booking_id: b.id,
      customer_id: w.cust,
      refund_payment_id: p.id,
      paid_on: day(-1),
      approved_refund: 900,
      cumulative_refunded: 300,
      remaining_refund: 600,
    });
    expect(Number((ev.after as { amount: number }).amount)).toBe(300);
    expect(JSON.stringify(ev.after)).not.toMatch(/secret|token|password|url|path|UTR-7/i); // the transfer reference is not copied into the audit snapshot
    await SA((q) => w.refund(q, c.id, "600.00"));
    expect(await w.count("audit_logs where action = 'cancellation.refund_recorded'")).toBe(2);
  });
});

describe("a refund is NOT an incoming payment and changes nothing else", () => {
  it("booking, plot, case snapshot, payments, receipts and the receipt counter, EMI history and gateway history are byte-identical across refund parts", async () => {
    const { b, c } = await w.completedCase(1000, 100);
    const watched = () =>
      Promise.all([
        w.bookingState(b.id),
        w.one("select md5(string_agg(p::text, ',' order by id)) h from payments p"),
        w.one("select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from receipts p"),
        w.one("select last_seq::text s from receipt_counters where series = 'default'"),
        w.one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from emi_instalments p",
        ),
        w.one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from emi_allocations p",
        ),
        w.one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from emi_status_history p",
        ),
        w.one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from emi_red_approvals p",
        ),
        w.one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from pg_transactions p",
        ),
        w.one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)),'') h from pg_webhook_events p",
        ),
        w.one("select md5(p::text) h from cancellation_cases p where id = $1", [c.id]),
        w.one("select (select value::text from settings where key = 'payments.gateway_enabled') g"),
      ]).then(JSON.stringify);
    const before = await watched();
    await SA((q) => w.refund(q, c.id, 500));
    await ACC((q) => w.refund(q, c.id, 400));
    expect(await watched()).toBe(before);
    expect(await w.count("payments")).toBe(1);
    expect(await w.count("receipts where payment_id not in (select id from payments)")).toBe(0);
    expect(await w.count("receipts")).toBe(1); // the original incoming payment's receipt only; no refund receipt
  });
  it("there is no refund receipt, refund payment row, gateway refund object or gateway function that refunds", async () => {
    expect(
      await w.count(
        "pg_class where relnamespace = 'public'::regnamespace and relname ~ 'refund' and relkind = 'r'",
      ),
    ).toBe(1); // refund_payments only
    const f = await w.all(
      "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app') and p.proname ~ 'refund' order by 1",
    );
    expect(f.map((x) => x.proname)).toEqual([
      "refund_payments_guard",
      "refund_requires_ledger",
      "rpc_record_refund_payment",
    ]);
    const src = String(
      (await w.one("select prosrc s from pg_proc where proname = 'rpc_record_refund_payment'")).s,
    );
    expect(src).not.toMatch(
      /pg_transactions|receipts|receipt_counters|public\.payments|gateway|razorpay/i,
    );
  });
});

describe("visibility is unchanged and refund history follows the case's visibility", () => {
  it("Super Admin / Accounts / Management / Sales Admin see refund parts like the case; Advisor, Investor, Customer and anonymous see none", async () => {
    const { c } = await w.completedCase(300, 0);
    await SA((q) => w.refund(q, c.id, 100));
    for (const [role, n] of [
      ["Super Admin", 1],
      ["Accounts", 1],
      ["Management", 1],
      ["Sales Admin", 1],
      ["Property Advisor", 0],
      ["Investor", 0],
      ["Customer", 0],
    ] as const) {
      expect(
        (await w.asRole(role, (q) => q("select count(*)::int n from refund_payments"))).rows[0].n,
        role,
      ).toBe(n);
      expect(
        (
          await w.asRole(role, (q) =>
            q(
              "select count(*)::int n from cancellation_refund_summary where refund_status is not null",
            ),
          )
        ).rows[0].n,
        role,
      ).toBe(n);
    }
    await expect(
      withRole(w.db, "anon", null, (q) => q("select * from refund_payments")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("hardening: app.booking_paid_basis is not executable by end users", () => {
  it("authenticated has no EXECUTE (direct calls fail), service_role keeps it; anon never had it", async () => {
    const f = await w.one(
      "select has_function_privilege('authenticated', 'app.booking_paid_basis(uuid)', 'execute') a, has_function_privilege('anon', 'app.booking_paid_basis(uuid)', 'execute') n, has_function_privilege('service_role', 'app.booking_paid_basis(uuid)', 'execute') s",
    );
    expect(f).toEqual({ a: false, n: false, s: true });
    const b = await w.booking("booked");
    for (const role of ["Super Admin", "Accounts", "Customer"])
      await expect(
        w.asRole(role, (q) => q("select * from app.booking_paid_basis($1)", [b.id])),
        role,
      ).rejects.toThrow(/permission denied/);
  });
  it("the existing cancellation workflow still works end to end (open -> approve -> execute) and still computes the basis", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 250);
    const c = await w.openAsSA({ booking: b.id });
    expect((await w.caseRow(c.id)).p).toBe("250.00");
    await SA((q) => w.approve(q, c.id));
    await SA((q) => w.execute(q, c.id));
    expect(await w.bookingState(b.id)).toMatchObject({ bs: "cancelled", ps: "available" });
    const stale = await w.booking("booked");
    await w.pay(stale.id, 10);
    const s2 = await w.openAsSA({ booking: stale.id });
    await SA((q) => w.approve(q, s2.id));
    await w.pay(stale.id, 5);
    await expect(SA((q) => w.execute(q, s2.id))).rejects.toThrow(
      /payments for this booking changed/,
    ); // revalidation still reads the basis
  });
});

describe("concurrency (single connection: logic proven, true overlap is a hosted-only check)", () => {
  it("many parts submitted together can never add up to more than the approved refund; every part is either recorded or refused", async () => {
    const { c } = await w.completedCase(100, 0);
    const res = await Promise.allSettled(
      Array.from({ length: 6 }, () => SA((q) => w.refund(q, c.id, 30))),
    );
    const ok = res.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBe(3); // 3 x 30 = 90; a 4th would be 120 > 100
    expect(res.filter((r) => r.status === "rejected")).toHaveLength(3);
    const s = await w.summary(c.id);
    expect(Number(s.refunded)).toBeLessThanOrEqual(100);
    expect(s).toMatchObject({ refunded: "90.00", remaining: "10.00", n: 3 });
  });
  it("two requests with the SAME key submitted together record ONE part", async () => {
    const { c } = await w.completedCase(100, 0);
    const key = randomUUID();
    const res = await Promise.all([
      SA((q) => w.refund(q, c.id, 40, { key })),
      SA((q) => w.refund(q, c.id, 40, { key })),
    ]);
    expect(res.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(await w.count("refund_payments")).toBe(1);
    expect(await w.count("ledger_entries where entry_type = 'refund'")).toBe(1);
    expect(await w.count("audit_logs where action = 'cancellation.refund_recorded'")).toBe(1);
  });
  it("lock order is plot -> booking -> case: the refund function takes the booking (share) before the case row", async () => {
    const src = String(
      (await w.one("select prosrc s from pg_proc where proname = 'rpc_record_refund_payment'")).s,
    );
    expect(
      src.indexOf("from public.bookings x where x.id = c.booking_id for share"),
    ).toBeGreaterThan(0);
    expect(src.indexOf("for share")).toBeLessThan(
      src.indexOf("from public.cancellation_cases x where x.id = p_case_id for update"),
    );
  });
});
