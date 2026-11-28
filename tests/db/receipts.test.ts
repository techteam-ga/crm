// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3 / Sub-milestone 3B — money receipts (FR-ACC-003, SEC-05, SEC-13). PGlite + shim: proves SQL, constraints, triggers, RLS,
 * grants, atomicity and numbering. PGlite has ONE connection, so "concurrent" calls below are serialised by the engine: they prove
 * the lock/uniqueness LOGIC (one receipt, contiguous numbers), while truly parallel transactions are only provable on the hosted
 * stack. The receipt number format is a DEV PLACEHOLDER (CD-5) — nothing here treats it as final.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let booked: string;
let cust: string;
let custOfLogin: string;
let bookedOfLogin: string;
let mType: string;
let mMode: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
type PayResult = {
  id: string;
  replayed: boolean;
  receipt_id: string | null;
  receipt_no: string | null;
};
const pay = (
  q: Q,
  o: Partial<{
    booking: string;
    customer: string;
    amount: unknown;
    ref: string | null;
    key: string;
  }> = {},
) =>
  q("select public.rpc_record_payment($1,$2,$3,$4,$5,$6,'2026-10-05',$7) r", [
    o.booking ?? booked,
    o.customer ?? cust,
    o.amount === undefined ? 1250.5 : o.amount,
    mType,
    mMode,
    o.ref === undefined ? "TXN-1" : o.ref,
    o.key ?? randomUUID(),
  ]).then((r) => r.rows[0].r as PayResult);
const asAcc = <T>(fn: (q: Q) => Promise<T>, opts?: { commit?: boolean }) =>
  asUser(db, ids["Accounts"], fn as never, opts) as Promise<T>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const count = async (t: string) => Number((await one(`select count(*)::int n from ${t}`)).n);
const audit = async (action: string) =>
  (await db.query("select * from audit_logs where action = $1 order by id", [action])).rows as {
    actor_login: string;
    entity_id: string;
    after: Record<string, unknown>;
  }[];

/** A payment recorded BEFORE receipts existed (the 2 hosted ZZ-TEST payments are of this kind): payment + ledger, no receipt. */
async function legacyPayment(amount = 99.5, ref = "LEGACY-1") {
  await db.exec("alter table payments disable trigger payments_receipt_required");
  let pid = "";
  await db.transaction(async (tx) => {
    pid = (
      await tx.query<{ id: string }>(
        "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, txn_ref, payment_date, idempotency_key, collected_by) values ($1,$2,$3,$4,$5,$6,'2026-10-01',gen_random_uuid(),$7) returning id",
        [booked, cust, amount, mType, mMode, ref, ids["Accounts"]],
      )
    ).rows[0].id;
    await tx.query(
      "insert into ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by) values ($1,$2,'payment',$3,'payment',$4,$5)",
      [cust, booked, amount, pid, ids["Accounts"]],
    );
  });
  await db.exec("alter table payments enable trigger payments_receipt_required");
  return pid;
}

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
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
  const mk = async (name: string, user?: string) =>
    (
      await db.query<{ id: string }>(
        "insert into customers (name, source_id, user_id) values ($1,$2,$3) returning id",
        [name, src, user ?? null],
      )
    ).rows[0].id;
  cust = await mk("Asha Verma");
  custOfLogin = await mk("Cara Customer", ids["Customer"]);
  const reserve = (p: string, c: string) =>
    asUser(
      db,
      ids["Sales Admin"],
      (q) =>
        q("select public.rpc_reserve_plot($1,$2) id", [p, c]).then((r) => r.rows[0].id as string),
      { commit: true },
    );
  const confirm = (id: string) =>
    asUser(
      db,
      ids["Sales Admin"],
      (q) => q("select public.rpc_confirm_booking($1, 2500, 0, 'emi')", [id]),
      { commit: true },
    );
  booked = await reserve(await plot("P1"), cust);
  await confirm(booked);
  bookedOfLogin = await reserve(await plot("P2"), custOfLogin);
  await confirm(bookedOfLogin);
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

describe("receipt creation (FR-ACC-003)", () => {
  it("a new payment atomically gets exactly one receipt with the placeholder number, linked to payment, booking and customer", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    expect(r).toMatchObject({ replayed: false, receipt_no: "DEV-RCPT-000001" });
    expect(await count("receipts")).toBe(1);
    const rc = await one(
      "select id, payment_id, booking_id, customer_id, amount::text a, receipt_series s, receipt_seq::int q, receipt_no, numbering_scheme, origin, issued_by from receipts",
    );
    expect(rc).toMatchObject({
      id: r.receipt_id,
      payment_id: r.id,
      booking_id: booked,
      customer_id: cust,
      a: "1250.50",
      s: "default",
      q: 1,
      receipt_no: "DEV-RCPT-000001",
      numbering_scheme: "dev-placeholder-v1",
      origin: "payment",
      issued_by: ids["Accounts"],
    });
    expect(await count("payments")).toBe(1);
    expect(await count("ledger_entries")).toBe(1);
  });

  it("the snapshot holds the SRS Fig. 6 fields plus the layout v2 figures — amount is exact text, no tax fields", async () => {
    const r = await asAcc((q) => pay(q, { ref: "UTR-77" }), { commit: true });
    const s = (await one("select snapshot from receipts where id = $1", [r.receipt_id]))
      .snapshot as Record<string, unknown>;
    expect(s).toEqual({
      schema_version: 2,
      payment_id: r.id,
      booking_id: booked,
      customer_id: cust,
      project: "Eco Vista",
      plot_no: "P1",
      customer: "Asha Verma",
      associate: null,
      payment_type: "ZZ-TEST Type",
      payment_mode: "ZZ-TEST Mode",
      amount: "1250.50",
      txn_ref: "UTR-77",
      payment_date: "2026-10-05",
      collected_by: login("Accounts"),
      collected_by_user_id: login("Accounts"),
      // layout v2: first payment of the booking -> BOOKING AMOUNT RECEIPT; the plot has no area, so no price can be derived (CD-2)
      receipt_kind: "booking",
      customer_phone: null,
      payment_type_code: null,
      payment_mode_code: null,
      total_price: null,
      paid_before: "0.00",
      paid_to_date: "1250.50",
      outstanding: null,
      emi_seq: null,
      emi_count: null,
    });
    expect(JSON.stringify(s)).not.toMatch(/gst|tax|sac|hsn|gstin|invoice|signature/i);
  });

  it("layout v2: later payments get a MONEY RECEIPT with paid-before / paid-to-date / outstanding frozen at issue time", async () => {
    await db.query(
      "update plots set area = 100 where id = (select plot_id from bookings where id = $1)",
      [booked],
    );
    await db.query("update customers set phone = '+91 98765 43210' where id = $1", [cust]);
    const snap = async (rid: unknown) =>
      (await one("select snapshot from receipts where id = $1", [rid])).snapshot as Record<
        string,
        unknown
      >;
    const first = await asAcc((q) => pay(q, { amount: 1000 }), { commit: true });
    expect(await snap(first.receipt_id)).toMatchObject({
      receipt_kind: "booking",
      customer_phone: "+91 98765 43210",
      total_price: "250000.00", // 100 x 2500 - 0 (placeholder basis)
      paid_before: "0.00",
      paid_to_date: "1000.00",
      outstanding: "249000.00",
    });
    const second = await asAcc((q) => pay(q, { amount: 500 }), { commit: true });
    expect(await snap(second.receipt_id)).toMatchObject({
      receipt_kind: "money",
      paid_before: "1000.00",
      paid_to_date: "1500.00",
      outstanding: "248500.00",
    });
    // the first receipt is immutable: it still says "booking" with its own figures
    expect(await snap(first.receipt_id)).toMatchObject({
      receipt_kind: "booking",
      paid_to_date: "1000.00",
    });
  });

  it("layout v2: a reversed earlier payment is not counted as paid (and does not make the next one a 'money' receipt)", async () => {
    const first = await asAcc((q) => pay(q, { amount: 1000 }), { commit: true });
    await asAcc(
      (q) => q("select public.rpc_reverse_payment($1,'wrong amount entered')", [first.id]),
      {
        commit: true,
      },
    );
    const next = await asAcc((q) => pay(q, { amount: 700 }), { commit: true });
    expect(
      (await one("select snapshot from receipts where id = $1", [next.receipt_id])).snapshot,
    ).toMatchObject({ receipt_kind: "booking", paid_before: "0.00", paid_to_date: "700.00" });
  });

  it("the snapshot does not change when current master / customer / project data changes later", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    await db.query("update master_items set label = 'Renamed Mode' where id = $1", [mMode]);
    await db.query("update customers set name = 'Changed Name' where id = $1", [cust]);
    await db.query("update projects set name = 'Renamed Project'");
    await db.query(
      "update plots set plot_no = 'ZZ-9' where id = (select plot_id from bookings where id = $1)",
      [booked],
    );
    const s = (await one("select snapshot from receipts where id = $1", [r.receipt_id]))
      .snapshot as Record<string, string>;
    expect(s).toMatchObject({
      payment_mode: "ZZ-TEST Mode",
      customer: "Asha Verma",
      project: "Eco Vista",
      plot_no: "P1",
    });
  });

  it("the database proves the receipt matches its payment: wrong amount / booking / customer / unknown payment are refused", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    await db.exec("alter table receipts disable trigger receipts_no_change");
    const ins = (o: {
      pid?: string;
      booking?: string;
      customer?: string;
      amount?: number;
      snapAmount?: string;
    }) =>
      db.query(
        "insert into receipts (payment_id, booking_id, customer_id, amount, receipt_series, receipt_seq, receipt_no, numbering_scheme, origin, snapshot, issued_by) values ($1,$2,$3,$4,'default',99,'X-99','s','payment',$5::jsonb,$6)",
        [
          o.pid ?? r.id,
          o.booking ?? booked,
          o.customer ?? cust,
          o.amount ?? 1250.5,
          JSON.stringify({
            schema_version: 1,
            payment_id: o.pid ?? r.id,
            project: "p",
            plot_no: "p",
            customer: "c",
            associate: null,
            payment_type: "t",
            payment_mode: "m",
            amount: o.snapAmount ?? "1250.50",
            txn_ref: null,
            payment_date: "2026-10-05",
            collected_by: "x",
          }),
          ids["Accounts"],
        ],
      );
    await db.query("delete from receipts").catch(() => undefined);
    await expectDbError(ins({ amount: 1 }), /foreign key|snapshot must match/i);
    await expectDbError(ins({ customer: custOfLogin }), /foreign key/i);
    await expectDbError(ins({ booking: bookedOfLogin }), /foreign key/i);
    await expectDbError(
      ins({ pid: "00000000-0000-4000-8000-000000000000" }),
      /foreign key|snapshot must match/i,
    );
    await expectDbError(ins({ snapAmount: "1.00" }), /snapshot must match/i);
    await db.exec("alter table receipts enable trigger receipts_no_change");
  });

  it("requires every SRS snapshot key (a snapshot missing a field is refused)", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    const rid = r.receipt_id as string;
    expect(
      (await one("select jsonb_typeof(snapshot) t from receipts where id = $1", [rid])).t,
    ).toBe("object");
    await expectDbError(
      db.exec(`insert into receipts (payment_id, booking_id, customer_id, amount, receipt_series, receipt_seq, receipt_no, numbering_scheme, origin, snapshot, issued_by)
        select id, booking_id, customer_id, amount, 'default', 50, 'X-50', 's', 'payment', '{"payment_id":"${r.id}","amount":"1250.50"}'::jsonb, collected_by from payments where id = '${r.id}'`),
      /check constraint|snapshot/i,
    );
  });
});

describe("one receipt per payment + idempotency", () => {
  it("replaying a payment returns the SAME payment and receipt and allocates no new number", async () => {
    const key = randomUUID();
    const a = await asAcc((q) => pay(q, { key }), { commit: true });
    const b = await asAcc((q) => pay(q, { key }), { commit: true });
    expect(b).toMatchObject({
      id: a.id,
      replayed: true,
      receipt_id: a.receipt_id,
      receipt_no: a.receipt_no,
    });
    expect(await count("receipts")).toBe(1);
    expect(Number((await one("select last_seq::int s from receipt_counters")).s)).toBe(1);
  });
  it("the database refuses a second receipt for one payment (unique index), even for the owner", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    await db.exec("alter table receipts disable trigger receipts_a_guard");
    await expectDbError(
      db.query(
        `insert into receipts (payment_id, booking_id, customer_id, amount, receipt_series, receipt_seq, receipt_no, numbering_scheme, origin, snapshot, issued_by)
        select payment_id, booking_id, customer_id, amount, 'default', 500, 'DEV-RCPT-000500', numbering_scheme, 'payment', snapshot, issued_by from receipts where id = $1`,
        [r.receipt_id],
      ),
      /receipts_payment_idx|duplicate key/i,
    );
    await db.exec("alter table receipts enable trigger receipts_a_guard");
  });
  it("two different payments never share a receipt number", async () => {
    const a = await asAcc((q) => pay(q), { commit: true });
    const b = await asAcc((q) => pay(q), { commit: true });
    expect([a.receipt_no, b.receipt_no]).toEqual(["DEV-RCPT-000001", "DEV-RCPT-000002"]);
  });
});

describe("pre-3B payments: explicit, authorised, idempotent issuance (no migration-time backfill)", () => {
  it("a legacy payment has NO receipt until someone issues it, and its payment/ledger rows are never modified", async () => {
    const pid = await legacyPayment();
    expect(await count("receipts")).toBe(0);
    const before = JSON.stringify(
      (await db.query("select p::text from payments p where id = $1", [pid])).rows,
    );
    const r = await asAcc(
      (q) =>
        q("select public.rpc_issue_receipt($1) r", [pid]).then(
          (x) => x.rows[0].r as { id: string; receipt_no: string; replayed: boolean },
        ),
      { commit: true },
    );
    expect(r).toMatchObject({ receipt_no: "DEV-RCPT-000001", replayed: false });
    expect(
      JSON.stringify((await db.query("select p::text from payments p where id = $1", [pid])).rows),
    ).toBe(before);
    expect((await one("select origin, amount::text a from receipts")).origin).toBe("backfill");
  });
  it("issuing again (or twice at once) returns the same receipt and consumes one number only", async () => {
    const pid = await legacyPayment();
    const call = () =>
      asAcc(
        (q) =>
          q("select public.rpc_issue_receipt($1) r", [pid]).then(
            (x) => x.rows[0].r as { id: string; replayed: boolean },
          ),
        { commit: true },
      );
    const [a, b] = await Promise.all([call(), call()]);
    expect(a.id).toBe(b.id);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    const c = await call();
    expect(c).toMatchObject({ id: a.id, replayed: true });
    expect(await count("receipts")).toBe(1);
    expect(Number((await one("select last_seq::int s from receipt_counters")).s)).toBe(1);
  });
  it("is refused for an unknown payment, and for any role without accounts.add (and scope all)", async () => {
    const pid = await legacyPayment();
    await expectDbError(
      asAcc((q) => q("select public.rpc_issue_receipt('00000000-0000-4000-8000-000000000000')")),
      /payment not found/i,
    );
    for (const r of [
      "Management",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => q("select public.rpc_issue_receipt($1)", [pid])),
        /not allowed to issue receipts/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) => q("select public.rpc_issue_receipt($1)", [pid])),
      /permission denied/i,
    );
    await db.query(
      "update role_permissions set data_scope = 'own' where role_id = (select id from roles where name = 'Accounts') and module_key = 'accounts'",
    );
    await expectDbError(
      asAcc((q) => q("select public.rpc_issue_receipt($1)", [pid])),
      /not allowed to issue receipts/i,
    );
    expect(await count("receipts")).toBe(0);
  });
  it("a payment recorded while the receipt trigger is armed cannot be a legacy one (new payments always get receipts)", async () => {
    await expectDbError(
      db.transaction(async (tx) => {
        await tx.query(
          "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by) values ($1,$2,5,$3,$4,'2026-10-05',gen_random_uuid(),$5)",
          [booked, cust, mType, mMode, ids["Accounts"]],
        );
        await tx.query(
          "insert into ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by) select customer_id, booking_id, 'payment', amount, 'payment', id, collected_by from payments",
        );
      }),
      /must have its receipt/i,
    );
    expect(await count("payments")).toBe(0);
  });
});

describe("atomicity: payment + ledger + receipt commit together or not at all", () => {
  it("a receipt-allocation failure rolls back the payment AND the ledger entry and consumes no number", async () => {
    await db.exec("alter table receipt_counters disable trigger receipt_counters_guard");
    await db.query("delete from receipt_counters");
    await expectDbError(
      asAcc((q) => pay(q), { commit: true }),
      /receipt numbering is not configured/i,
    );
    expect(await count("payments")).toBe(0);
    expect(await count("ledger_entries")).toBe(0);
    expect(await count("receipts")).toBe(0);
    expect(
      (await audit("payments.created")).length + (await audit("receipts.created")).length,
    ).toBe(0);
  });
  it("a receipt INSERT failure (number collision) rolls everything back and leaves the counter unchanged", async () => {
    await asAcc((q) => pay(q), { commit: true });
    await db.query("update receipt_counters set pad_width = 6"); // no-op, keeps the counter row
    await db.exec("alter table receipt_counters disable trigger receipt_counters_guard");
    await db.query("update receipt_counters set last_seq = 0"); // simulate a corrupted counter -> next number collides with #1
    await db.exec("alter table receipt_counters enable trigger receipt_counters_guard");
    await expectDbError(
      asAcc((q) => pay(q, { amount: 5 }), { commit: true }),
      /receipts_series_seq_idx|receipts_no_idx|duplicate key/i,
    );
    expect(await count("payments")).toBe(1);
    expect(await count("ledger_entries")).toBe(1);
    expect(await count("receipts")).toBe(1);
    expect(Number((await one("select last_seq::int s from receipt_counters")).s)).toBe(0);
  });
  it("refused payments (invalid input) leave no receipt, no number consumed and no audit", async () => {
    await expectDbError(
      asAcc((q) => pay(q, { amount: 0 })),
      /greater than zero/i,
    );
    await expectDbError(
      asAcc((q) => pay(q, { amount: 1.005 })),
      /decimal/i,
    );
    expect(await count("receipts")).toBe(0);
    expect(Number((await one("select last_seq::int s from receipt_counters")).s)).toBe(0);
    expect((await audit("receipts.created")).length).toBe(0);
  });
});

describe("receipt numbering (CD-5 unresolved: DEV PLACEHOLDER)", () => {
  it("ships ONE counter flagged as a placeholder and is not a legal format", async () => {
    const c = await one(
      "select series, prefix, pad_width::int w, scheme, last_seq::int s, is_placeholder, description from receipt_counters",
    );
    expect(c).toMatchObject({
      series: "default",
      prefix: "DEV-RCPT-",
      w: 6,
      scheme: "dev-placeholder-v1",
      s: 0,
      is_placeholder: true,
    });
    expect(String(c.description)).toMatch(/PLACEHOLDER.*CD-5/i);
  });
  it("many 'concurrent' new payments get unique, contiguous numbers", async () => {
    const rs = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => asAcc((q) => pay(q, { amount: n }), { commit: true })),
    );
    expect(new Set(rs.map((r) => r.receipt_no)).size).toBe(5);
    expect(
      (
        await db.query<{ s: number }>("select receipt_seq::int s from receipts order by 1")
      ).rows.map((r) => r.s),
    ).toEqual([1, 2, 3, 4, 5]);
    expect(Number((await one("select last_seq::int s from receipt_counters")).s)).toBe(5);
  });
  it("replacing the format later affects NEW receipts only; issued numbers are never rewritten", async () => {
    const a = await asAcc((q) => pay(q), { commit: true });
    await db.query(
      "update receipt_counters set prefix = 'FINAL/', pad_width = 4, scheme = 'client-confirmed-v1', is_placeholder = false",
    );
    const b = await asAcc((q) => pay(q), { commit: true });
    expect(a.receipt_no).toBe("DEV-RCPT-000001");
    expect(b.receipt_no).toBe("FINAL/0002");
    expect(
      (await db.query("select receipt_no, numbering_scheme from receipts order by receipt_seq"))
        .rows,
    ).toEqual([
      { receipt_no: "DEV-RCPT-000001", numbering_scheme: "dev-placeholder-v1" },
      { receipt_no: "FINAL/0002", numbering_scheme: "client-confirmed-v1" },
    ]);
  });
  it("the counter can only move forward and cannot be deleted or truncated", async () => {
    await asAcc((q) => pay(q), { commit: true });
    await expectDbError(db.query("update receipt_counters set last_seq = 0"), /only move forward/i);
    await expectDbError(db.query("delete from receipt_counters"), /cannot be removed/i);
    await expectDbError(
      db.query("truncate receipt_counters"),
      /cannot be changed or removed|foreign key/i,
    );
  });
  it("receipt numbers are unique", async () => {
    await asAcc((q) => pay(q), { commit: true });
    expect(
      (
        await db.query(
          "select indexdef from pg_indexes where indexname in ('receipts_no_idx','receipts_payment_idx','receipts_series_seq_idx')",
        )
      ).rows.length,
    ).toBe(3);
  });
});

describe("immutability (SEC-13) and direct-write denial", () => {
  it("UPDATE / DELETE / TRUNCATE of receipts and receipt documents are refused for every writer, including the owner", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    for (const sql of [
      `update receipts set amount = 1 where id = '${r.receipt_id}'`,
      `update receipts set receipt_no = 'HACK' where id = '${r.receipt_id}'`,
      `update receipts set payment_id = gen_random_uuid() where id = '${r.receipt_id}'`,
      `update receipts set snapshot = '{}'::jsonb where id = '${r.receipt_id}'`,
      `delete from receipts where id = '${r.receipt_id}'`,
      "truncate receipts",
    ])
      await expectDbError(db.query(sql), /cannot be changed or removed|foreign key/i);
    expect((await one("select receipt_no, amount::text a from receipts")).receipt_no).toBe(
      "DEV-RCPT-000001",
    );
  });
  it("end users have NO direct write privilege and cannot even see the counter; anon has nothing", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    for (const role of ["Super Admin", "Accounts"] as const) {
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q("update receipts set amount = 1 where id = $1", [r.receipt_id]),
        ),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("delete from receipts")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q(
            "insert into receipt_documents (receipt_id, storage_path, size_bytes, sha256) values ($1,'x',1,repeat('a',64))",
            [r.receipt_id],
          ),
        ),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("select * from receipt_counters")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("update receipt_counters set last_seq = 100")),
        /permission denied/i,
      );
    }
    for (const t of ["receipts", "receipt_documents", "receipt_counters"])
      await expectDbError(
        withRole(db, "anon", null, (q) => q(`select * from ${t}`)),
        /permission denied/i,
      );
  });
});

describe("visibility (RLS) — existing grants only", () => {
  it("Super Admin / Accounts / Management / Sales Admin see all; Customer sees only their own customer's; Advisor / Investor none; anon none", async () => {
    const a = await asAcc((q) => pay(q), { commit: true });
    const b = await asAcc((q) => pay(q, { booking: bookedOfLogin, customer: custOfLogin }), {
      commit: true,
    });
    const seen = async (role: string) =>
      (await asUser(db, ids[role], (q) => q("select id from receipts order by id"))).rows.map(
        (r) => r.id,
      );
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect((await seen(r)).sort()).toEqual([a.receipt_id, b.receipt_id].sort());
    expect(await seen("Customer")).toEqual([b.receipt_id]);
    expect(await seen("Property Advisor")).toEqual([]);
    expect(await seen("Investor")).toEqual([]);
  });
  it("self_downline scope or a revoked view fails closed", async () => {
    await asAcc((q) => pay(q), { commit: true });
    await db.query(
      "update role_permissions set data_scope = 'self_downline' where role_id = (select id from roles where name = 'Management') and module_key = 'accounts'",
    );
    expect((await asUser(db, ids["Management"], (q) => q("select id from receipts"))).rows).toEqual(
      [],
    );
    await db.query(
      "update role_permissions set can_view = false where role_id = (select id from roles where name = 'Sales Admin') and module_key = 'accounts'",
    );
    expect(
      (await asUser(db, ids["Sales Admin"], (q) => q("select id from receipts"))).rows,
    ).toEqual([]);
  });
  it("payment recording itself is still refused for Management / Sales Admin / Advisor / Investor / Customer (3A permission plan unchanged)", async () => {
    for (const r of [
      "Management",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => pay(q)),
        /not allowed to record payments/i,
      );
    expect(await count("receipts")).toBe(0);
  });
});

describe("private storage metadata and server-only helpers", () => {
  it("the receipts bucket is private, PDF-only and size-limited", async () => {
    const b = (
      await db.query(
        "select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'receipts'",
      )
    ).rows[0] as {
      public: boolean;
      file_size_limit: string | number;
      allowed_mime_types: string[];
    };
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(2 * 1024 * 1024);
    expect([...b.allowed_mime_types]).toEqual(["application/pdf"]);
  });
  it("registering a PDF is service-role only, derives the key from the receipt, and is idempotent", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    const path = `receipts/${cust}/${r.receipt_id}.pdf`;
    const reg = (q: Q, p = path, sha = "a".repeat(64)) =>
      q("select public.rpc_register_receipt_document($1,$2,100,$3) r", [r.receipt_id, p, sha]).then(
        (x) => x.rows[0].r as { id: string; sha256: string },
      );
    for (const role of ["Accounts", "Super Admin"] as const)
      await expectDbError(
        asUser(db, ids[role], (q) => reg(q)),
        /permission denied/i,
      );
    await expectDbError(
      withRole(db, "anon", null, (q) => reg(q)),
      /permission denied/i,
    );
    const first = await withRole(db, "service_role", null, (q) => reg(q), { commit: true });
    const again = await withRole(db, "service_role", null, (q) => reg(q, path, "b".repeat(64)), {
      commit: true,
    });
    expect(again).toEqual(first); // the original registration stands
    expect(await count("receipt_documents")).toBe(1);
    await expectDbError(
      withRole(db, "service_role", null, (q) =>
        reg(q, `receipts/${custOfLogin}/${r.receipt_id}.pdf`),
      ),
      /unexpected storage key/i,
    );
    await expectDbError(
      withRole(db, "service_role", null, (q) => reg(q, "../../etc/passwd")),
      /unexpected storage key/i,
    );
    // documents are append-only and readable only with receipt visibility
    await expectDbError(
      db.query("update receipt_documents set size_bytes = 1"),
      /cannot be changed or removed/i,
    );
    expect(
      (await asUser(db, ids["Management"], (q) => q("select id from receipt_documents"))).rows
        .length,
    ).toBe(1);
    expect(
      (await asUser(db, ids["Property Advisor"], (q) => q("select id from receipt_documents")))
        .rows,
    ).toEqual([]);
  });
  it("auditing access is service-role only and never records a link or path", async () => {
    const r = await asAcc((q) => pay(q), { commit: true });
    const call = (q: Q) =>
      q("select public.rpc_audit_receipt_access($1,$2,'10.0.0.1','test-agent')", [
        ids["Accounts"],
        r.receipt_id,
      ]);
    await expectDbError(asAcc(call), /permission denied/i);
    await withRole(db, "service_role", null, call, { commit: true });
    const [a] = await audit("receipts.accessed");
    expect(a).toMatchObject({ actor_login: login("Accounts"), entity_id: r.receipt_id });
    expect(JSON.stringify(a.after)).toBe(JSON.stringify({ receipt_id: r.receipt_id }));
  });
});

describe("audit (SEC-09)", () => {
  it("records receipts.created once, with the actor; a replay and refused attempts add nothing; no secrets", async () => {
    const key = randomUUID();
    const r = await asAcc((q) => pay(q, { key }), { commit: true });
    await asAcc((q) => pay(q, { key }), { commit: true });
    await expectDbError(
      asAcc((q) => pay(q, { amount: 0 })),
      /greater than zero/i,
    );
    const rows = await audit("receipts.created");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_login: login("Accounts"), entity_id: r.receipt_id });
    expect(rows[0].after).toMatchObject({
      receipt_no: "DEV-RCPT-000001",
      payment_id: r.id,
      origin: "payment",
    });
    expect((await audit("payments.created")).length).toBe(1);
    const all = JSON.stringify(
      (await db.query("select before, after from audit_logs where action like 'receipts.%'")).rows,
    );
    expect(all).not.toMatch(/password|secret|token|api_?key|signed|https?:\/\//i);
  });
  it("issuing a legacy receipt is audited once, by the issuing user; repeating it adds nothing", async () => {
    const pid = await legacyPayment();
    await asAcc((q) => q("select public.rpc_issue_receipt($1)", [pid]), { commit: true });
    await asAcc((q) => q("select public.rpc_issue_receipt($1)", [pid]), { commit: true });
    const rows = await audit("receipts.created");
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_login).toBe(login("Accounts"));
    expect(rows[0].after).toMatchObject({ origin: "backfill" });
  });
});

describe("scope of Milestone 3B", () => {
  it("adds receipts, receipt_documents and receipt_counters only — no reversal / refund / tax tables or columns (the 3E gateway tables are the only 'pg_' tables)", async () => {
    expect(
      (
        await db.query(
          "select tablename from pg_tables where schemaname = 'public' and tablename ~ 'refund|reversal|pg_|expense|cancell|penalt|razorpay|invoice|tax' order by 1",
        )
      ).rows,
    ).toEqual([
      { tablename: "cancellation_cases" }, // 3D-A: cancellation case + its two child tables; still NO refund-payment table
      { tablename: "cancellation_government_fees" },
      { tablename: "cancellation_other_deductions" },
      { tablename: "pg_transactions" },
      { tablename: "pg_webhook_events" },
      { tablename: "project_expenses" }, // 3F-A1: project accounting only, no link to customer money
      { tablename: "refund_payments" }, // 3D-D: append-only parts of a completed cancellation case's refund (money going OUT; not a payment)
    ]);
    expect(
      (
        await db.query(
          "select column_name from information_schema.columns where table_name in ('receipts','receipt_documents','receipt_counters') and column_name ~* 'gst|tax|sac|hsn|signature|balance|outstanding'",
        )
      ).rows,
    ).toEqual([]);
  });
  it("3A financial rows are never rewritten by receipts: payments and ledger entries keep their original content", async () => {
    const pid = await legacyPayment(10, "KEEP");
    const before = JSON.stringify(
      (
        await db.query(
          "select p::text from payments p union all select l::text from ledger_entries l",
        )
      ).rows,
    );
    await asAcc((q) => q("select public.rpc_issue_receipt($1)", [pid]), { commit: true });
    expect(
      JSON.stringify(
        (
          await db.query(
            "select p::text from payments p union all select l::text from ledger_entries l",
          )
        ).rows,
      ),
    ).toBe(before);
  });
});
