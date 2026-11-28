// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3 / Sub-milestone 3A — manual payments and the customer ledger foundation (FR-ACC-002, 007; SEC-09, SEC-13).
 * PGlite + shim: proves SQL, constraints, triggers, RLS, grants and atomicity; NOT the real Supabase stack, and PGlite has one
 * connection so truly parallel transactions are only provable on the hosted stack (idempotency is proved by key lookup + the
 * unique index). Master values below are TEST-ONLY: production seeds keep payment_mode / payment_type empty (CD-4).
 */
let db: PGlite;
const ids: Record<string, string> = {};
let booked: string; // a confirmed booking
let reservedBk: string; // an unconfirmed reservation
let releasedBk: string; // a released reservation
let cust: string;
let custOther: string;
let custOfLogin: string;
let bookedCustomerLogin: string; // a booked booking of the Customer-role's linked customer
let mType: string;
let mMode: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const pay = (
  q: Q,
  o: Partial<{
    booking: string;
    customer: string;
    amount: unknown;
    type: string;
    mode: string;
    ref: string | null;
    date: string;
    key: string;
  }> = {},
) =>
  q("select public.rpc_record_payment($1,$2,$3,$4,$5,$6,$7,$8) r", [
    o.booking ?? booked,
    o.customer ?? cust,
    o.amount === undefined ? 1000 : o.amount,
    o.type ?? mType,
    o.mode ?? mMode,
    o.ref === undefined ? "TXN-1" : o.ref,
    o.date ?? "2026-10-05",
    o.key ?? randomUUID(),
  ]).then((r) => r.rows[0].r as { id: string; replayed: boolean });
const count = async (t: string) =>
  Number(((await db.query(`select count(*)::int n from ${t}`)).rows[0] as { n: number }).n);
const audit = async (action: string) =>
  (await db.query("select * from audit_logs where action = $1 order by id", [action])).rows as {
    actor_login: string;
    entity_id: string;
    after: Record<string, unknown>;
  }[];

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
  custOther = await mk("Other Person");
  custOfLogin = await mk("Cara Customer", ids["Customer"]);
  const sa = (fn: (q: Q) => Promise<unknown>) =>
    asUser(db, ids["Sales Admin"], fn as never, { commit: true });
  const reserve = (p: string, c: string) =>
    asUser(
      db,
      ids["Sales Admin"],
      (q) =>
        q("select public.rpc_reserve_plot($1,$2) id", [p, c]).then((r) => r.rows[0].id as string),
      { commit: true },
    );
  const confirm = (id: string) =>
    sa((q) => q("select public.rpc_confirm_booking($1, 2500, 0, 'emi')", [id]));
  booked = await reserve(await plot("P1"), cust);
  await confirm(booked);
  reservedBk = await reserve(await plot("P2"), cust);
  releasedBk = await reserve(await plot("P3"), cust);
  await db.exec("alter table bookings disable trigger bookings_a_guard");
  await db.query(
    "update bookings set reserved_at = now() - interval '3 days', reserved_until = now() - interval '1 day' where id = $1",
    [releasedBk],
  );
  await db.exec("alter table bookings enable trigger bookings_a_guard");
  await asUser(
    db,
    ids["Sales Admin"],
    (q) => q("select public.rpc_release_reservation($1)", [releasedBk]),
    { commit: true },
  );
  bookedCustomerLogin = await reserve(await plot("P4"), custOfLogin);
  await confirm(bookedCustomerLogin);
  // TEST-ONLY master values (production keeps these lists empty until the client confirms them)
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
const asAccounts = <T>(fn: (q: Q) => Promise<T>, opts?: { commit?: boolean }) =>
  asUser(db, ids["Accounts"], fn as never, opts) as Promise<T>;

describe("authorised manual payment (FR-ACC-007)", () => {
  it("Super Admin and Accounts record a payment: payment row + ledger entry + audit, atomically", async () => {
    for (const role of ["Super Admin", "Accounts"] as const) {
      const r = await asUser(db, ids[role], (q) => pay(q, { amount: 1250.5, ref: "  UTR-77 " }), {
        commit: true,
      });
      expect(r.replayed).toBe(false);
      const p = (
        await db.query(
          "select amount::text a, txn_ref, source, collected_by, booking_id, customer_id, payment_date::text d from payments where id = $1",
          [r.id],
        )
      ).rows[0] as Record<string, string>;
      expect(p).toMatchObject({
        a: "1250.50",
        txn_ref: "UTR-77",
        source: "manual",
        collected_by: ids[role],
        booking_id: booked,
        customer_id: cust,
        d: "2026-10-05",
      });
      const l = (
        await db.query(
          "select entry_type, amount::text a, source_type, source_id, posted_by from ledger_entries where source_id = $1",
          [r.id],
        )
      ).rows;
      expect(l).toEqual([
        {
          entry_type: "payment",
          a: "1250.50",
          source_type: "payment",
          source_id: r.id,
          posted_by: ids[role],
        },
      ]);
    }
    expect(await count("payments")).toBe(2);
    expect(await count("ledger_entries")).toBe(2);
  });

  it("a blank transaction reference is stored as NULL; an over-long one is refused", async () => {
    const r = await asAccounts((q) => pay(q, { ref: "   " }));
    await asAccounts((q) => pay(q, { ref: null }));
    await expectDbError(
      asAccounts((q) => pay(q, { ref: "x".repeat(101) })),
      /too long/i,
    );
    expect(r.replayed).toBe(false);
  });
  it("needs no approval workflow and no price: any positive amount is accepted (no overpayment rule — CD-10)", async () => {
    await asAccounts((q) => pay(q, { amount: 999999999999.99 }), { commit: true });
    await asAccounts((q) => pay(q, { amount: 0.01 }), { commit: true });
    expect(await count("payments")).toBe(2);
  });
});

describe("permission boundaries and RLS", () => {
  it("refuses Management, Sales Admin (view only), Property Advisor, Investor and Customer — nothing is written", async () => {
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
    expect(await count("payments")).toBe(0);
    expect(await count("ledger_entries")).toBe(0);
  });
  it("refuses an inactive account and anon", async () => {
    await db.query("update users set status = 'inactive' where id = $1", [ids["Accounts"]]);
    await expectDbError(
      asAccounts((q) => pay(q)),
      /not allowed to record payments/i,
    );
    await expectDbError(
      withRole(db, "anon", null, (q) => pay(q)),
      /permission denied/i,
    );
  });
  it("refuses a holder of accounts.add whose scope is not 'all' (fails closed)", async () => {
    await db.query(
      "update role_permissions set data_scope = 'own' where role_id = (select id from roles where name = 'Accounts') and module_key = 'accounts'",
    );
    await expectDbError(
      asAccounts((q) => pay(q)),
      /not allowed to record payments/i,
    );
  });
  it("refuses a writer who cannot see the booking (no bookings.view)", async () => {
    await db.query(
      "update role_permissions set can_view = false where role_id = (select id from roles where name = 'Accounts') and module_key = 'bookings'",
    );
    await expectDbError(
      asAccounts((q) => pay(q)),
      /booking not found/i,
    );
  });
  it("end users have NO direct write privilege on any financial table; anon has no access at all", async () => {
    const r = await asAccounts((q) => pay(q), { commit: true });
    for (const role of ["Super Admin", "Accounts"] as const) {
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q(
            "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by) values ($1,$2,5,$3,$4,'2026-10-05',gen_random_uuid(),$5)",
            [booked, cust, mType, mMode, ids[role]],
          ),
        ),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("update payments set amount = 1 where id = $1", [r.id])),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("delete from payments where id = $1", [r.id])),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) =>
          q(
            "insert into ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by) values ($1,$2,'payment',5,'payment',gen_random_uuid(),$3)",
            [cust, booked, ids[role]],
          ),
        ),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("delete from ledger_entries")),
        /permission denied/i,
      );
      await expectDbError(
        asUser(db, ids[role], (q) => q("update ledger_entry_types set side = 'debit'")),
        /permission denied/i,
      );
    }
    for (const t of [
      "payments",
      "ledger_entries",
      "customer_ledger",
      "customer_ledger_totals",
      "booking_payment_totals",
      "ledger_entry_types",
    ])
      await expectDbError(
        withRole(db, "anon", null, (q) => q(`select * from ${t}`)),
        /permission denied/i,
      );
  });
  it("anon cannot execute the payment function", async () => {
    await expectDbError(
      withRole(db, "anon", null, (q) => pay(q)),
      /permission denied/i,
    );
  });

  it("visibility: Super Admin / Accounts / Management / Sales Admin see all; Customer sees only their own customer's; Advisor / Investor none", async () => {
    const a = await asAccounts((q) => pay(q), { commit: true });
    const b = await asAccounts(
      (q) => pay(q, { booking: bookedCustomerLogin, customer: custOfLogin, amount: 50 }),
      { commit: true },
    );
    const seen = async (role: string) => ({
      p: (await asUser(db, ids[role], (q) => q("select id from payments order by id"))).rows.map(
        (r) => r.id,
      ),
      l: (
        await asUser(db, ids[role], (q) =>
          q("select source_id from ledger_entries order by source_id"),
        )
      ).rows.map((r) => r.source_id),
    });
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect((await seen(r)).p.sort()).toEqual([a.id, b.id].sort());
    expect(await seen("Customer")).toEqual({ p: [b.id], l: [b.id] });
    expect(await seen("Property Advisor")).toEqual({ p: [], l: [] });
    expect(await seen("Investor")).toEqual({ p: [], l: [] });
  });
  it("a self_downline scope, or a revoked view, sees nothing (fails closed)", async () => {
    await asAccounts((q) => pay(q), { commit: true });
    await db.query(
      "update role_permissions set data_scope = 'self_downline' where role_id = (select id from roles where name = 'Management') and module_key = 'accounts'",
    );
    expect((await asUser(db, ids["Management"], (q) => q("select id from payments"))).rows).toEqual(
      [],
    );
    await db.query(
      "update role_permissions set can_view = false where role_id = (select id from roles where name = 'Sales Admin') and module_key = 'accounts'",
    );
    expect(
      (await asUser(db, ids["Sales Admin"], (q) => q("select id from ledger_entries"))).rows,
    ).toEqual([]);
  });
  it("releases the accounts permission module", async () => {
    expect(
      (await db.query("select released from permission_modules where key = 'accounts'")).rows[0],
    ).toEqual({ released: true });
  });
});

describe("booking / customer validation", () => {
  it("rejects an unknown booking, a mismatched customer, an unknown customer and a null customer", async () => {
    await expectDbError(
      asAccounts((q) => pay(q, { booking: "00000000-0000-4000-8000-000000000000" })),
      /booking not found/i,
    );
    await expectDbError(
      asAccounts((q) => pay(q, { customer: custOther })),
      /does not match the booking/i,
    );
    await expectDbError(
      asAccounts((q) => pay(q, { customer: "00000000-0000-4000-8000-000000000000" })),
      /does not match the booking/i,
    );
    await expectDbError(
      asAccounts((q) =>
        q(
          "select public.rpc_record_payment($1,null,10,$2,$3,null,'2026-10-05',gen_random_uuid())",
          [booked, mType, mMode],
        ),
      ),
      /does not match the booking/i,
    );
    expect(await count("payments")).toBe(0);
  });
  it("only a confirmed (booked) booking accepts payments: reservation and released are refused", async () => {
    await expectDbError(
      asAccounts((q) => pay(q, { booking: reservedBk })),
      /confirmed \(booked\) booking; this one is reserved/i,
    );
    await expectDbError(
      asAccounts((q) => pay(q, { booking: releasedBk })),
      /this one is released/i,
    );
    expect(await count("payments")).toBe(0);
  });
  it("the DATABASE refuses a (booking, customer) pair that does not belong together, even for the table owner", async () => {
    await expectDbError(
      db.query(
        "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by) values ($1,$2,5,$3,$4,'2026-10-05',gen_random_uuid(),$5)",
        [booked, custOther, mType, mMode, ids["Accounts"]],
      ),
      /foreign key/i,
    );
  });
});

describe("amount validation (NUMERIC(14,2), never rounded)", () => {
  const bad = async (amount: unknown, re: RegExp) => {
    await expectDbError(
      asAccounts((q) => pay(q, { amount })),
      re,
    );
    expect(await count("payments")).toBe(0);
  };
  it("rejects zero, negative, null", async () => {
    await bad(0, /greater than zero/i);
    await bad(-1, /greater than zero/i);
    await bad(-0.01, /greater than zero/i);
    await bad(null, /greater than zero/i);
  });
  it("rejects more than 2 decimal places instead of rounding", async () => {
    await bad(100.005, /at most 2 decimal/i);
    await bad(0.001, /at most 2 decimal/i);
    await bad("10.999", /at most 2 decimal/i);
  });
  it("rejects values beyond NUMERIC(14,2)", async () => {
    await bad("1000000000000.00", /too large/i);
  });
  it("stores money exactly (no float drift) and the ledger totals add exactly", async () => {
    await asAccounts((q) => pay(q, { amount: "0.10" }), { commit: true });
    await asAccounts((q) => pay(q, { amount: "0.20" }), { commit: true });
    const t = (
      await db.query(
        "select total_credit::text c, total_debit::text d, entry_count n from customer_ledger_totals where customer_id = $1",
        [cust],
      )
    ).rows[0];
    expect(t).toEqual({ c: "0.30", d: "0.00", n: 2 });
    const cols = (
      await db.query(
        "select data_type, numeric_precision p, numeric_scale s from information_schema.columns where table_schema='public' and table_name in ('payments','ledger_entries') and column_name = 'amount'",
      )
    ).rows;
    expect(cols).toEqual([
      { data_type: "numeric", p: 14, s: 2 },
      { data_type: "numeric", p: 14, s: 2 },
    ]);
  });
  it("uses no floating-point money type anywhere in the new tables", async () => {
    expect(
      (
        await db.query(
          "select count(*)::int n from information_schema.columns where table_schema='public' and table_name in ('payments','ledger_entries','ledger_entry_types') and data_type in ('real','double precision','money')",
        )
      ).rows[0],
    ).toEqual({ n: 0 });
  });
});

describe("master data", () => {
  it("production seed leaves payment modes / types EMPTY (CD-4)", async () => {
    const fresh = await freshDb();
    expect(
      (
        await fresh.query(
          "select count(*)::int n from master_items where master_type in ('payment_mode','payment_type')",
        )
      ).rows[0],
    ).toEqual({ n: 0 });
    await fresh.close();
  });
  it("requires an ACTIVE item of the right master type for both fields", async () => {
    const wrong = (
      await db.query<{ id: string }>(
        "select id from master_items where master_type = 'customer_source' limit 1",
      )
    ).rows[0].id;
    await expectDbError(
      asAccounts((q) => pay(q, { type: wrong })),
      /active Payment Type/i,
    );
    await expectDbError(
      asAccounts((q) => pay(q, { mode: mType })),
      /active Payment Mode/i,
    );
    await expectDbError(
      asAccounts((q) => pay(q, { type: "00000000-0000-4000-8000-000000000000" })),
      /active Payment Type/i,
    );
    await db.query("update master_items set is_active = false where id = $1", [mMode]);
    await expectDbError(
      asAccounts((q) => pay(q)),
      /active Payment Mode/i,
    );
    expect(await count("payments")).toBe(0);
  });
});

describe("idempotency (FR-ACC-007 duplicate protection)", () => {
  it("the same key and details returns the ORIGINAL payment and writes nothing more", async () => {
    const key = randomUUID();
    const first = await asAccounts((q) => pay(q, { key }), { commit: true });
    const again = await asAccounts((q) => pay(q, { key }), { commit: true });
    const third = await asAccounts((q) => pay(q, { key, ref: "TXN-1" }), { commit: true });
    expect(first.replayed).toBe(false);
    expect(again).toMatchObject({ id: first.id, replayed: true });
    expect(third.id).toBe(first.id);
    expect(await count("payments")).toBe(1);
    expect(await count("ledger_entries")).toBe(1);
    expect((await audit("payments.created")).length).toBe(1);
    expect((await audit("ledger_entries.created")).length).toBe(1);
  });
  it("the same key with ANY different detail is refused", async () => {
    const key = randomUUID();
    await asAccounts((q) => pay(q, { key }), { commit: true });
    for (const o of [
      { amount: 1001 },
      { ref: "OTHER" },
      { date: "2026-10-06" },
      { booking: bookedCustomerLogin, customer: custOfLogin },
    ])
      await expectDbError(
        asAccounts((q) => pay(q, { key, ...o })),
        /already used for a different payment/i,
      );
    expect(await count("payments")).toBe(1);
  });
  it("a different key is a different payment (two identical-looking payments are allowed on purpose)", async () => {
    await asAccounts((q) => pay(q), { commit: true });
    await asAccounts((q) => pay(q), { commit: true });
    expect(await count("payments")).toBe(2);
  });
  it("keys are scoped per collector", async () => {
    const key = randomUUID();
    await asUser(db, ids["Super Admin"], (q) => pay(q, { key }), { commit: true });
    await asAccounts((q) => pay(q, { key }), { commit: true });
    expect(await count("payments")).toBe(2);
  });
  it("the unique index is the backstop: a second row with the same collector + key cannot exist (even for the owner)", async () => {
    const key = randomUUID();
    await asAccounts((q) => pay(q, { key }), { commit: true });
    await expectDbError(
      db.exec(`begin; insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by)
        values ('${booked}','${cust}',5,'${mType}','${mMode}','2026-10-05','${key}','${ids["Accounts"]}'); commit;`),
      /payments_idempotency_idx|duplicate key/i,
    );
    await db.exec("rollback").catch(() => undefined);
  });
  it("a missing key is refused", async () => {
    await expectDbError(
      asAccounts((q) =>
        q("select public.rpc_record_payment($1,$2,10,$3,$4,null,'2026-10-05',null)", [
          booked,
          cust,
          mType,
          mMode,
        ]),
      ),
      /request key is required/i,
    );
  });
});

describe("atomicity: payment and ledger exist together or not at all", () => {
  it("a failure while writing the ledger rolls the payment back (nothing persists, no audit)", async () => {
    await db.query("delete from ledger_entry_types"); // makes the ledger insert fail AFTER the payment insert
    await expectDbError(
      asAccounts((q) => pay(q), { commit: true }),
      /foreign key|ledger_entries/i,
    );
    expect(await count("payments")).toBe(0);
    expect(await count("ledger_entries")).toBe(0);
    expect((await audit("payments.created")).length).toBe(0);
    expect((await audit("ledger_entries.created")).length).toBe(0);
  });
  it("any writer — including the table owner — cannot COMMIT a payment without its ledger entry", async () => {
    await expectDbError(
      db.transaction(async (tx) => {
        await tx.query(
          "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by) values ($1,$2,5,$3,$4,'2026-10-05',gen_random_uuid(),$5)",
          [booked, cust, mType, mMode, ids["Accounts"]],
        );
      }),
      /must have its ledger entry/i,
    );
    expect(await count("payments")).toBe(0);
  });
  it("a ledger entry must match a real payment (same booking, customer and amount)", async () => {
    const r = await asAccounts((q) => pay(q, { amount: 10 }), { commit: true });
    const ins = (amount: number, source: string, customer = cust, booking = booked) =>
      db.query(
        "insert into ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by) values ($1,$2,'payment',$3,'payment',$4,$5)",
        [customer, booking, amount, source, ids["Accounts"]],
      );
    await expectDbError(ins(11, "00000000-0000-4000-8000-000000000000"), /must match its payment/i);
    await expectDbError(ins(11, r.id), /must match its payment|duplicate key/i);
    await expectDbError(ins(10, r.id), /duplicate key|ledger_entries_source_idx/i); // one ledger entry per payment
    expect(await count("ledger_entries")).toBe(1);
  });
});

describe("immutable financial history (SEC-13)", () => {
  it("UPDATE, DELETE and TRUNCATE are refused for every writer, including the owner", async () => {
    const r = await asAccounts((q) => pay(q), { commit: true });
    for (const sql of [
      `update payments set amount = 1 where id = '${r.id}'`,
      `delete from payments where id = '${r.id}'`,
      "truncate payments",
      `update ledger_entries set amount = 1 where source_id = '${r.id}'`,
      `delete from ledger_entries where source_id = '${r.id}'`,
      "truncate ledger_entries cascade",
    ])
      await expectDbError(
        db.query(sql),
        /cannot be changed or removed|referenced in a foreign key/i,
      );
    expect(await count("payments")).toBe(1);
    expect((await db.query("select amount::text a from payments")).rows[0]).toEqual({
      a: "1000.00",
    });
  });
  it("a booking with payments cannot be deleted (history is kept)", async () => {
    await asAccounts((q) => pay(q), { commit: true });
    await expectDbError(
      db.query("delete from bookings where id = $1", [booked]),
      /foreign key|permission|violates/i,
    );
  });
});

describe("ledger (FR-ACC-002)", () => {
  it("shows the SRS debit / credit columns; a payment is on the mapped side (PLACEHOLDER convention, CD-19) and there is no balance", async () => {
    await asAccounts((q) => pay(q, { amount: 300 }), { commit: true });
    const rows = (
      await asAccounts((q) =>
        q("select debit::text d, credit::text c, entry_type from customer_ledger"),
      )
    ).rows;
    expect(rows).toEqual([{ d: "0.00", c: "300.00", entry_type: "payment" }]);
    const cols = (
      await db.query(
        "select column_name from information_schema.columns where table_name in ('customer_ledger','customer_ledger_totals','booking_payment_totals') and column_name ~* 'balance|outstanding|price'",
      )
    ).rows;
    expect(cols).toEqual([]);
    const t = (
      await db.query("select is_placeholder from ledger_entry_types where entry_type = 'payment'")
    ).rows[0];
    expect(t).toEqual({ is_placeholder: true });
  });
  it("the convention can be finalised by updating ONE mapping row, without touching any financial row", async () => {
    await asAccounts((q) => pay(q, { amount: 300 }), { commit: true });
    await db.query(
      "update ledger_entry_types set side = 'debit', is_placeholder = false where entry_type = 'payment'",
    );
    const rows = (
      await asAccounts((q) => q("select debit::text d, credit::text c from customer_ledger"))
    ).rows;
    expect(rows).toEqual([{ d: "300.00", c: "0.00" }]);
  });
  it("per-booking 'paid so far' is a fact about recorded payments", async () => {
    await asAccounts((q) => pay(q, { amount: 100.25 }), { commit: true });
    await asAccounts((q) => pay(q, { amount: 50 }), { commit: true });
    expect(
      (
        await asAccounts((q) =>
          q(
            "select payment_count n, total_paid::text t from booking_payment_totals where booking_id = $1",
            [booked],
          ),
        )
      ).rows[0],
    ).toEqual({ n: 2, t: "150.25" });
  });
  it("no ledger entry exists for a refused / failed payment", async () => {
    await expectDbError(
      asAccounts((q) => pay(q, { amount: 0 })),
      /greater than zero/i,
    );
    await expectDbError(
      asAccounts((q) => pay(q, { booking: reservedBk })),
      /booked/i,
    );
    expect(await count("ledger_entries")).toBe(0);
  });
});

describe("audit (SEC-09)", () => {
  it("records payments.created and ledger_entries.created with the actor, once per successful payment, and no secrets", async () => {
    const r = await asAccounts((q) => pay(q, { ref: "UTR-9" }), { commit: true });
    const [p] = await audit("payments.created");
    const [l] = await audit("ledger_entries.created");
    expect(p.actor_login).toBe(login("Accounts"));
    expect(p.entity_id).toBe(r.id);
    expect(p.after).toMatchObject({
      booking_id: booked,
      customer_id: cust,
      source: "manual",
      txn_ref: "UTR-9",
    });
    expect(l.after).toMatchObject({
      source_type: "payment",
      source_id: r.id,
      entry_type: "payment",
    });
    const all = JSON.stringify(
      (
        await db.query(
          "select before, after from audit_logs where action in ('payments.created','ledger_entries.created')",
        )
      ).rows,
    );
    expect(all).not.toMatch(/password|secret|token|api_?key|service/i);
  });
  it("refused and rolled-back attempts leave no audit rows", async () => {
    await expectDbError(
      asAccounts((q) => pay(q, { amount: 5.555 })),
      /decimal/i,
    );
    await expectDbError(
      asUser(db, ids["Management"], (q) => pay(q)),
      /not allowed/i,
    );
    expect(
      (await audit("payments.created")).length + (await audit("ledger_entries.created")).length,
    ).toBe(0);
  });
});

describe("scope of Milestone 3A", () => {
  it("adds payments, ledger_entries and ledger_entry_types (3A) — no refund / expense / reversal tables (the gateway tables arrive in 3E and only those)", async () => {
    const t = (
      await db.query(
        "select tablename from pg_tables where schemaname = 'public' and tablename ~ 'refund|reversal|pg_|expense|cancell|penalt|razorpay' order by 1",
      )
    ).rows;
    expect(t).toEqual([
      { tablename: "cancellation_cases" }, // 3D-A: cancellation case + its two child tables; still NO refund-payment table
      { tablename: "cancellation_government_fees" },
      { tablename: "cancellation_other_deductions" },
      { tablename: "pg_transactions" },
      { tablename: "pg_webhook_events" },
      { tablename: "project_expenses" }, // 3F-A1: project accounting only, no link to customer money
      { tablename: "refund_payments" }, // 3D-D: append-only parts of a completed cancellation case's refund (money going OUT; not a payment)
    ]);
  });
  it("does not add price / outstanding columns to bookings or plots, and the booking confirmation rule is unchanged", async () => {
    const cols = (
      await db.query(
        "select column_name from information_schema.columns where table_name in ('bookings','plots') and column_name ~* 'total|outstanding|net_price'",
      )
    ).rows;
    expect(cols).toEqual([]);
    // confirm still works with no payment (Week-2 rule unchanged)
    expect((await db.query("select status from bookings where id = $1", [booked])).rows[0]).toEqual(
      { status: "booked" },
    );
  });
});
