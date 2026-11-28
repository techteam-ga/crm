// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeGateway } from "@/server/gateway/fake";
import { processWebhook, type GatewayRpc, type GatewayRpcName } from "@/server/services/gateway";
import { createGatewayOrderOwn } from "@/server/services/portal-pay";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Finance BRD alignment, Phase 4 (G12 + G13): Customer portal isolation and Advisor OWN-scope finance.
 * PGlite only (no hosted writes, not actual-account UAT). Fixture:
 *   advisor C (tree root of C -> D), advisor F (separate), an unlinked advisor, customers A and B (each with a portal login).
 *   b1 = custA sold by C · b2 = custA sold by F · b3 = custB sold by D (C's downline) · b4 = custB company sale (no seller).
 */
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
let db: PGlite;
const ids: Record<string, string> = {};
const u: Record<string, string> = {};
const a: Record<string, string> = {}; // associates
const cust: Record<string, string> = {};
const bk: Record<string, string> = {};
let mType: string;
let mMode: string;

const as = <T>(user: string, fn: (q: Q) => Promise<T>, commit = false) =>
  asUser(db, user, fn as never, { commit }) as Promise<T>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query<any>(sql, p)).rows[0] as Record<string, any>;
const cnt = (user: string, table: string) =>
  as(user, (q) => q(`select count(*)::int n from ${table}`)).then((r) => r.rows[0].n as number);
const bookingsOf = (user: string, table: string) =>
  as(user, (q) => q(`select distinct booking_id from ${table}`)).then(
    (r) => new Set(r.rows.map((x) => x.booking_id as string)),
  );
const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + offset * 86_400_000),
  );

async function newAssociate(name: string, sponsor: string | null) {
  const pa = (await one("select id from ranks where code = 'CBP'")).id;
  return as(
    ids["Super Admin"],
    (q) =>
      q("select public.rpc_create_associate($1,$2,$3,$4,$5,$6,$7,$8) r", [
        name,
        pa,
        "2026-01-01",
        null,
        randomUUID(),
        sponsor,
        null,
        null,
      ]).then((r) => r.rows[0].r.id as string),
    true,
  );
}

beforeAll(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES)
    ids[r] = await createUser(db, { userId: r.toLowerCase().replace(/\s+/g, ".") + ".o", role: r });
  for (const n of ["advC", "advD", "advF", "advFree"])
    u[n] = await createUser(db, { userId: n.toLowerCase(), role: "Property Advisor" });
  u.custA = await createUser(db, { userId: "cust.a", role: "Customer" });
  u.custB = await createUser(db, { userId: "cust.b", role: "Customer" });
  u.custNone = await createUser(db, { userId: "cust.none", role: "Customer" }); // a customer login with NO customer record
  a.C = await newAssociate("Adv C", null);
  a.D = await newAssociate("Adv D", a.C);
  a.F = await newAssociate("Adv F", null);
  for (const k of ["C", "D", "F"])
    await as(
      ids["Super Admin"],
      (q) => q("select public.rpc_set_associate_login($1,$2)", [a[k], u[`adv${k}`]]),
      true,
    );

  const proj = (await one("insert into projects (name) values ('Eco Vista') returning id")).id;
  const src = (await one("select id from master_items where master_type = 'customer_source' limit 1")).id;
  const mkCust = async (name: string, user: string) =>
    (
      await one("insert into customers (name, source_id, user_id) values ($1,$2,$3) returning id", [
        name,
        src,
        user,
      ])
    ).id as string;
  cust.A = await mkCust("Asha Verma", u.custA);
  cust.B = await mkCust("Bimal Rao", u.custB);
  mType = (await one("insert into master_items (master_type, label) values ('payment_type','ZZ Type') returning id")).id;
  mMode = (await one("insert into master_items (master_type, label) values ('payment_mode','ZZ Online') returning id")).id;

  let n = 0;
  const sell = async (key: string, customer: string, seller: string | null, plan: "emi" | "full") => {
    const plot = (
      await one("insert into plots (project_id, plot_no, rate) values ($1,$2,100000) returning id", [
        proj,
        `P-${++n}`,
      ])
    ).id;
    const id = await as(
      ids["Super Admin"],
      (q) => q("select public.rpc_reserve_plot($1,$2,$3) id", [plot, customer, seller]).then((r) => r.rows[0].id as string),
      true,
    );
    await as(ids["Super Admin"], (q) => q("select public.rpc_confirm_booking($1,100000,0,$2)", [id, plan]), true);
    bk[key] = id;
    return id;
  };
  await sell("b1", cust.A, a.C, "emi");
  await sell("b2", cust.A, a.F, "emi");
  await sell("b3", cust.B, a.D, "emi");
  await sell("b4", cust.B, null, "full");
  const owner: Record<string, string> = { b1: cust.A, b2: cust.A, b3: cust.B, b4: cust.B };
  for (const k of ["b1", "b2", "b3"])
    await as(
      ids["Accounts"],
      (q) =>
        q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
          bk[k],
          owner[k],
          JSON.stringify([
            { seq: 1, dueDate: day(30), amount: 1000 },
            { seq: 2, dueDate: day(60), amount: 1000 },
          ]),
        ]),
      true,
    );
  for (const k of ["b1", "b2", "b3", "b4"])
    await as(
      ids["Accounts"],
      (q) =>
        q("select public.rpc_record_payment($1,$2,$3,$4,$5,$6,$7,$8,$9)", [
          bk[k],
          owner[k],
          500,
          mType,
          mMode,
          "T",
          day(0),
          randomUUID(),
          null,
        ]),
      true,
    );
  await db.query("update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'");
}, 300_000);
afterAll(async () => {
  await db.close();
});

const TABLES = ["payments", "ledger_entries", "receipts", "emi_instalments"] as const;

describe("staff scope is unchanged (accounts / management / sales admin / super admin)", () => {
  for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"]) {
    it(`${r} sees every booking's rows (all)`, async () => {
      expect((await bookingsOf(ids[r], "payments")).size).toBe(4);
      expect((await bookingsOf(ids[r], "receipts")).size).toBe(4);
      expect((await bookingsOf(ids[r], "ledger_entries")).size).toBe(4);
      expect((await bookingsOf(ids[r], "emi_instalments")).size).toBe(3);
    });
  }
});

describe("Customer portal isolation (customer A vs customer B)", () => {
  it("customer A sees only A's bookings in every finance table", async () => {
    for (const t of TABLES) {
      const s = await bookingsOf(u.custA, t);
      expect(s.has(bk.b3) || s.has(bk.b4)).toBe(false);
      expect(s.has(bk.b1) && s.has(bk.b2)).toBe(true);
    }
  });
  it("customer B sees only B's bookings (including the company sale b4)", async () => {
    const s = await bookingsOf(u.custB, "payments");
    expect([...s].sort()).toEqual([bk.b3, bk.b4].sort());
    const e = await bookingsOf(u.custB, "emi_instalments");
    expect([...e]).toEqual([bk.b3]);
  });
  it("security_invoker views follow the same isolation", async () => {
    const r = await as(u.custA, (q) => q("select booking_id from booking_emi_health"));
    expect(r.rows.map((x) => x.booking_id).sort()).toEqual([bk.b1, bk.b2].sort());
    const b = await as(u.custB, (q) => q("select id from bookings"));
    expect(b.rows.map((x) => x.id).sort()).toEqual([bk.b3, bk.b4].sort());
  });
  it("a customer login with no customer record sees nothing", async () => {
    for (const t of [...TABLES, "bookings"]) expect(await cnt(u.custNone, t)).toBe(0);
  });
  it("a customer cannot write anything financial", async () => {
    await expectDbError(
      as(u.custA, (q) => q("insert into payments (booking_id, customer_id, amount) values ($1,$2,1)", [bk.b1, cust.A])),
      /permission denied/,
    );
    await expectDbError(
      as(u.custA, (q) =>
        q("select public.rpc_record_payment($1,$2,1,$3,$4,'x',$5,$6,null)", [bk.b1, cust.A, mType, mMode, day(0), randomUUID()]),
      ),
      /SIGNATURE_FORBIDDEN/,
    );
  });
});

describe("Advisor OWN scope (bookings I sold)", () => {
  it("default permissions: Property Advisor holds accounts view own + emi view own; Investor none", async () => {
    const r = await db.query<any>(
      `select rp.module_key, rp.can_view, rp.can_add, rp.data_scope from role_permissions rp join roles r on r.id = rp.role_id
        where r.name = 'Property Advisor' and rp.module_key in ('accounts','emi') order by 1`,
    );
    expect(r.rows).toEqual([
      { module_key: "accounts", can_view: true, can_add: false, data_scope: "own" },
      { module_key: "emi", can_view: true, can_add: false, data_scope: "own" },
    ]);
    const inv = await db.query<any>(
      `select 1 from role_permissions rp join roles r on r.id = rp.role_id where r.name = 'Investor' and rp.module_key in ('accounts','emi','online_payments')`,
    );
    expect(inv.rows.length).toBe(0);
  });
  it("advisor C sees only b1 (own sale), not b2 (other advisor), b3 (downline, own scope) or b4", async () => {
    for (const t of TABLES) expect([...(await bookingsOf(u.advC, t))]).toEqual([bk.b1]);
  });
  it("advisor F sees only b2 even though customer A is shared with advisor C's booking", async () => {
    for (const t of TABLES) expect([...(await bookingsOf(u.advF, t))]).toEqual([bk.b2]);
  });
  it("advisor D sees only b3; an unlinked advisor sees nothing", async () => {
    expect([...(await bookingsOf(u.advD, "payments"))]).toEqual([bk.b3]);
    for (const t of TABLES) expect(await cnt(u.advFree, t)).toBe(0);
  });
  it("EMI views are scoped the same way", async () => {
    const r = await as(u.advC, (q) => q("select booking_id from booking_emi_list"));
    expect(r.rows.map((x) => x.booking_id)).toEqual([bk.b1]);
  });
  it("an advisor is read-only: no insert, no payment RPC, no receipt issue", async () => {
    await expectDbError(
      as(u.advC, (q) => q("insert into payments (booking_id, customer_id, amount) values ($1,$2,1)", [bk.b1, cust.A])),
      /permission denied/,
    );
    await expectDbError(
      as(u.advC, (q) =>
        q("select public.rpc_record_payment($1,$2,1,$3,$4,'x',$5,$6,null)", [bk.b1, cust.A, mType, mMode, day(0), randomUUID()]),
      ),
      /SIGNATURE_FORBIDDEN/,
    );
    await expectDbError(
      as(u.advC, (q) => q("select public.rpc_create_gateway_order($1,$2,1,$3,$4,$5,null)", [bk.b1, cust.A, mType, mMode, randomUUID()])),
      /SIGNATURE_FORBIDDEN/,
    );
  });
  it("Investor and anonymous have no finance access", async () => {
    for (const t of TABLES) expect(await cnt(ids["Investor"], t)).toBe(0);
    for (const t of TABLES)
      await expectDbError(withRole(db, "anon", null, (q) => q(`select * from ${t}`)), /permission denied/);
  });
  it("is fail closed for an unknown scope value is not storable and revoking the grant removes access", async () => {
    await db.query(
      "update role_permissions set can_view = false where module_key = 'accounts' and role_id = (select id from roles where name = 'Property Advisor')",
    );
    expect(await cnt(u.advC, "payments")).toBe(0);
    await db.query(
      "update role_permissions set can_view = true where module_key = 'accounts' and role_id = (select id from roles where name = 'Property Advisor')",
    );
    expect(await cnt(u.advC, "payments")).toBe(1);
  });
});

describe("Advisor self_downline scope (existing hierarchy)", () => {
  beforeAll(async () => {
    await db.query(
      "update role_permissions set data_scope = 'self_downline' where module_key in ('accounts','emi') and role_id = (select id from roles where name = 'Property Advisor')",
    );
  });
  afterAll(async () => {
    await db.query(
      "update role_permissions set data_scope = 'own' where module_key in ('accounts','emi') and role_id = (select id from roles where name = 'Property Advisor')",
    );
  });
  it("advisor C sees own sale b1 AND downline D's sale b3, not b2 / b4", async () => {
    for (const t of TABLES) expect([...(await bookingsOf(u.advC, t))].sort()).toEqual([bk.b1, bk.b3].sort());
  });
  it("advisor D (a leaf) still sees only b3; advisor F only b2", async () => {
    expect([...(await bookingsOf(u.advD, "payments"))]).toEqual([bk.b3]);
    expect([...(await bookingsOf(u.advF, "payments"))]).toEqual([bk.b2]);
  });
  it("an unlinked advisor still sees nothing", async () => {
    expect(await cnt(u.advFree, "payments")).toBe(0);
  });
});

describe("customer-safe Pay Now (rpc_create_own_gateway_order)", () => {
  const own = (user: string, booking: string, customer: string, amt = 100, key = randomUUID(), inst: string | null = null) =>
    as(
      user,
      (q) =>
        q("select public.rpc_create_own_gateway_order($1,$2,$3,$4,$5,$6,$7) r", [booking, customer, amt, mType, mMode, key, inst]).then(
          (r) => r.rows[0].r as { id: string; replayed: boolean; amount_paise: number },
        ),
      true,
    );
  it("Customer holds online_payments add own by default", async () => {
    const r = await one(
      "select can_view, can_add, data_scope from role_permissions rp join roles r on r.id = rp.role_id where r.name='Customer' and rp.module_key='online_payments'",
    );
    expect(r).toEqual({ can_view: true, can_add: true, data_scope: "own" });
  });
  it("creates an order for the caller's own booking; a repeat with the same key replays", async () => {
    const key = randomUUID();
    const r1 = await own(u.custA, bk.b1, cust.A, 100, key);
    expect(r1.replayed).toBe(false);
    expect(r1.amount_paise).toBe(10000);
    const r2 = await own(u.custA, bk.b1, cust.A, 100, key);
    expect(r2.replayed).toBe(true);
    expect(r2.id).toBe(r1.id);
  });
  it("IDOR: another customer's booking / customer id is 'not found'; no row is created", async () => {
    const before = (await one("select count(*)::int n from pg_transactions")).n;
    await expectDbError(own(u.custA, bk.b3, cust.B), /SIGNATURE_NOT_FOUND/);
    await expectDbError(own(u.custA, bk.b1, cust.B), /SIGNATURE_NOT_FOUND/);
    await expectDbError(own(u.custB, bk.b1, cust.A), /SIGNATURE_NOT_FOUND/);
    await expectDbError(own(u.custNone, bk.b1, cust.A), /SIGNATURE_NOT_FOUND/);
    expect((await one("select count(*)::int n from pg_transactions")).n).toBe(before);
  });
  it("an instalment of another customer's booking is refused; an own instalment over-amount is refused", async () => {
    const other = (await one("select id from emi_instalments where booking_id = $1 and seq = 1", [bk.b3])).id;
    await expectDbError(own(u.custA, bk.b1, cust.A, 100, randomUUID(), other), /SIGNATURE_NOT_FOUND/);
    const mine = (await one("select id from emi_instalments where booking_id = $1 and seq = 1", [bk.b1])).id;
    await expectDbError(own(u.custA, bk.b1, cust.A, 5000, randomUUID(), mine), /exceeds the amount still due/);
    expect((await own(u.custA, bk.b1, cust.A, 100, randomUUID(), mine)).replayed).toBe(false);
  });
  it("staff and advisors cannot use the customer variant; customers cannot use the staff variant", async () => {
    await expectDbError(own(ids["Accounts"], bk.b1, cust.A), /SIGNATURE_FORBIDDEN/);
    await expectDbError(own(u.advC, bk.b1, cust.A), /SIGNATURE_FORBIDDEN/);
    await expectDbError(own(ids["Investor"], bk.b1, cust.A), /SIGNATURE_FORBIDDEN/);
    await expectDbError(
      as(u.custA, (q) => q("select public.rpc_create_gateway_order($1,$2,1,$3,$4,$5,null)", [bk.b1, cust.A, mType, mMode, randomUUID()])),
      /SIGNATURE_FORBIDDEN/,
    );
  });
  it("amount, masters and booking status are validated", async () => {
    await expectDbError(own(u.custA, bk.b1, cust.A, 0), /greater than zero/);
    await expectDbError(own(u.custA, bk.b1, cust.A, 1.234), /2 decimal places/);
    await expectDbError(
      as(u.custA, (q) => q("select public.rpc_create_own_gateway_order($1,$2,5,$3,$4,$5,null)", [bk.b1, cust.A, mMode, mMode, randomUUID()])),
      /active Payment Type/,
    );
  });
  it("pg_transactions: a customer reads only his own; the other customer and advisors read none", async () => {
    await own(u.custB, bk.b3, cust.B, 50);
    const a1 = await as(u.custA, (q) => q("select distinct customer_id from pg_transactions"));
    expect(a1.rows.map((x) => x.customer_id)).toEqual([cust.A]);
    const b1 = await as(u.custB, (q) => q("select distinct customer_id from pg_transactions"));
    expect(b1.rows.map((x) => x.customer_id)).toEqual([cust.B]);
    expect(await cnt(u.advC, "pg_transactions")).toBe(0);
    expect(await cnt(ids["Accounts"], "pg_transactions")).toBeGreaterThan(1);
  });
  it("a customer cannot write pg_transactions directly", async () => {
    await expectDbError(
      as(u.custA, (q) => q("update pg_transactions set status = 'success'")),
      /permission denied/,
    );
  });
  it("disabled gateway refuses", async () => {
    await db.query("update settings set value = 'false'::jsonb where key = 'payments.gateway_enabled'");
    await expectDbError(own(u.custA, bk.b1, cust.A, 10), /not enabled/);
    await db.query("update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'");
  });
});

describe("Pay Now service flow (fake gateway): order -> verified webhook -> payment + receipt for the OWN booking", () => {
  const SIG: Record<GatewayRpcName, [string, string][]> = {
    rpc_attach_gateway_order: [["p_id", "uuid"], ["p_order_id", "text"]],
    rpc_gateway_note_checkout: [["p_order_id", "text"]],
    rpc_apply_gateway_event: [
      ["p_event_id", "text"], ["p_event_type", "text"], ["p_order_id", "text"], ["p_payment_id", "text"], ["p_outcome", "text"],
      ["p_amount_paise", "bigint"], ["p_currency", "text"], ["p_payload_sha256", "text"], ["p_verified_via", "text"],
      ["p_paid_at", "timestamptz"], ["p_failure_code", "text"],
    ],
    rpc_audit_pg_recheck: [["p_actor", "uuid"], ["p_pg_transaction_id", "uuid"], ["p_result", "text"]],
  };
  const svc: GatewayRpc = (fn, args) =>
    withRole(
      db,
      "service_role",
      null,
      async (q) => {
        const sig = SIG[fn];
        const r = await q(
          `select public.${fn}(${sig.map(([n, t], i) => `${n} => $${i + 1}::${t}`).join(", ")}) r`,
          sig.map(([n]) => args[n] ?? null),
        );
        return r.rows[0].r;
      },
      { commit: true },
    );
  const userDb = (sub: string) =>
    ({
      rpc: (fn: string, args: Record<string, unknown>) => {
        const names = ["p_booking_id", "p_customer_id", "p_amount", "p_payment_type_id", "p_payment_mode_id", "p_idempotency_key", "p_instalment_id"];
        const types = ["uuid", "uuid", "numeric", "uuid", "uuid", "uuid", "uuid"];
        return asUser(
          db,
          sub,
          async (q) =>
            (
              await q(
                `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}::${types[i]}`).join(", ")}) r`,
                names.map((n) => args[n] ?? null),
              )
            ).rows[0].r,
          { commit: true },
        ).then(
          (data) => ({ data, error: null }),
          (error) => ({ data: null, error }),
        );
      },
    }) as never;
  const counts = () =>
    one(
      "select (select count(*) from payments)::int p, (select count(*) from receipts)::int r, (select count(*) from emi_allocations)::int a",
    );
  const deliver = (gw: FakeGateway, paymentId: string) => {
    const w = gw.webhookFor(paymentId);
    return processWebhook({ adapter: gw, rpc: svc }, w.body, {
      signature: w.headers["x-razorpay-signature"],
      eventId: w.headers["x-razorpay-event-id"],
    });
  };

  it("posts one payment + receipt + allocation on the customer's own instalment after the verified webhook", async () => {
    const gw = new FakeGateway();
    const inst = (await one("select id from emi_instalments where booking_id = $1 and seq = 2", [bk.b1])).id;
    const before = await counts();
    const co = await createGatewayOrderOwn(
      { db: userDb(u.custA), adapter: gw, rpc: svc },
      { bookingId: bk.b1, customerId: cust.A, amount: 400, paymentTypeId: mType, paymentModeId: mMode, instalmentId: inst, idempotencyKey: randomUUID() },
    );
    expect(co.amountPaise).toBe(40000);
    expect(co.fake).toBe(true);
    const attempt = gw.attempt(co.orderId, "pay");
    const r = await deliver(gw, attempt.paymentId);
    expect(r.body.data && "outcome" in r.body.data ? r.body.data.outcome : null).toBe("posted");
    const after = await counts();
    expect(after).toEqual({ p: before.p + 1, r: before.r + 1, a: before.a + 1 });
    const pay = await one("select customer_id, booking_id, source from payments where pg_transaction_id = $1", [co.transactionId]);
    expect(pay).toEqual({ customer_id: cust.A, booking_id: bk.b1, source: "gateway" });
    // the new receipt is visible to customer A and the advisor who sold b1, never to customer B or advisor F
    const rc = (await one("select id from receipts where payment_id = (select id from payments where pg_transaction_id = $1)", [co.transactionId])).id;
    const sees = async (user: string) => (await as(user, (q) => q("select id from receipts where id = $1", [rc]))).rows.length;
    expect(await sees(u.custA)).toBe(1);
    expect(await sees(u.advC)).toBe(1);
    expect(await sees(u.custB)).toBe(0);
    expect(await sees(u.advF)).toBe(0);
  });

  it("a failed attempt posts nothing", async () => {
    const gw = new FakeGateway();
    const before = await counts();
    const co = await createGatewayOrderOwn(
      { db: userDb(u.custB), adapter: gw, rpc: svc },
      { bookingId: bk.b3, customerId: cust.B, amount: 100, paymentTypeId: mType, paymentModeId: mMode, idempotencyKey: randomUUID() },
    );
    await deliver(gw, gw.attempt(co.orderId, "fail").paymentId);
    expect(await counts()).toEqual(before);
    expect(["created", "failed"]).toContain((await one("select status from pg_transactions where id = $1", [co.transactionId])).status);
  });

  it("the service refuses another customer's booking (not found) and creates no order", async () => {
    const gw = new FakeGateway();
    const n = (await one("select count(*)::int n from pg_transactions")).n;
    await expect(
      createGatewayOrderOwn(
        { db: userDb(u.custA), adapter: gw, rpc: svc },
        { bookingId: bk.b3, customerId: cust.A, amount: 100, paymentTypeId: mType, paymentModeId: mMode, idempotencyKey: randomUUID() },
      ),
    ).rejects.toMatchObject({ message: expect.stringMatching(/SIGNATURE_NOT_FOUND/) });
    expect((await one("select count(*)::int n from pg_transactions")).n).toBe(n);
  });
});
