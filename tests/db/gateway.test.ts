// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGateway, FAKE_KEY_SECRET, FAKE_WEBHOOK_SECRET } from "@/server/gateway/fake";
import {
  applyGatewayPayment,
  createGatewayOrder,
  handleCheckoutCallback,
  processWebhook,
  recheckTransaction,
  type GatewayRpc,
  type GatewayRpcName,
} from "@/server/services/gateway";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3 / Sub-milestones 3E-A..C — online-payment foundation, shared posting core, FAKE gateway. PGlite + test shim: proves SQL,
 * constraints, triggers, RLS, grants, atomicity and the REAL server services (webhook / callback / order creation) against a local
 * database. No Razorpay, no network, no credentials. Single connection: true parallelism is a hosted-only check; "concurrent" cases here are
 * serialised by the engine and prove the unique indexes and the row lock logic, not overlapping transactions.
 * Nothing here decides OI-14 (fee), CD-4 (masters), CD-15, CD-17 (late success / refunds), CD-20, CD-22 or OI-2.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let gw: FakeGateway;
let cust: string;
let emiBooking: string;
let fullBooking: string;
let reservedBooking: string;
let mType: string;
let mMode: string;
let inst: string[];
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const SIG: Record<GatewayRpcName, [string, string][]> = {
  rpc_attach_gateway_order: [
    ["p_id", "uuid"],
    ["p_order_id", "text"],
  ],
  rpc_gateway_note_checkout: [["p_order_id", "text"]],
  rpc_apply_gateway_event: [
    ["p_event_id", "text"],
    ["p_event_type", "text"],
    ["p_order_id", "text"],
    ["p_payment_id", "text"],
    ["p_outcome", "text"],
    ["p_amount_paise", "bigint"],
    ["p_currency", "text"],
    ["p_payload_sha256", "text"],
    ["p_verified_via", "text"],
    ["p_paid_at", "timestamptz"],
    ["p_failure_code", "text"],
  ],
  rpc_audit_pg_recheck: [
    ["p_actor", "uuid"],
    ["p_pg_transaction_id", "uuid"],
    ["p_result", "text"],
  ],
};
/** The service-role database functions, executed as the service role, each call in its own committed transaction. */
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
/** A minimal user-scoped client: only `.rpc` (all that order creation uses), executed as that signed-in user. */
const userDb = (sub: string) =>
  ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      const names = [
        "p_booking_id",
        "p_customer_id",
        "p_amount",
        "p_payment_type_id",
        "p_payment_mode_id",
        "p_idempotency_key",
        "p_instalment_id",
      ];
      const types = ["uuid", "uuid", "numeric", "uuid", "uuid", "uuid", "uuid"];
      return asUser(
        db,
        sub,
        async (q: Q) =>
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

const asAcc = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  asUser(db, ids["Accounts"], fn as never, c) as Promise<T>;
/** Each denied statement runs in its OWN transaction (a refused statement aborts the transaction it is in). */
const denied = (
  role: "authenticated" | "anon",
  sub: string | null,
  sql: string,
  params: unknown[] = [],
) =>
  expectDbError(
    withRole(db, role, sub, (q) => q(sql, params)),
    /permission denied/,
  );
const asRole = <T>(role: string, fn: (q: Q) => Promise<T>) =>
  asUser(db, ids[role], fn as never) as Promise<T>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const all = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows as Record<string, unknown>[];
const count = async (t: string) => Number((await one(`select count(*)::int n from ${t}`)).n);
const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + offset * 86_400_000),
  );

const snap = async () => ({
  payments: await count("payments"),
  ledger: await count("ledger_entries"),
  receipts: await count("receipts"),
  allocations: await count("emi_allocations"),
  counter: Number(
    (await one("select last_seq::int n from receipt_counters where series = 'default'")).n,
  ),
  events: await count("pg_webhook_events"),
  audit: await count("audit_logs"),
});
type Snap = Awaited<ReturnType<typeof snap>>;
const money = (a: Snap, b: Snap) => ({
  payments: b.payments - a.payments,
  ledger: b.ledger - a.ledger,
  receipts: b.receipts - a.receipts,
  allocations: b.allocations - a.allocations,
  counter: b.counter - a.counter,
});
const NOTHING = { payments: 0, ledger: 0, receipts: 0, allocations: 0, counter: 0 };
const ONE_PAYMENT = { payments: 1, ledger: 1, receipts: 1, allocations: 0, counter: 1 };
const ONE_EMI_PAYMENT = { ...ONE_PAYMENT, allocations: 1 };

const order = (
  amount: number,
  o: { instalment?: string | null; key?: string; booking?: string; by?: string } = {},
) =>
  createGatewayOrder(
    { db: userDb(ids[o.by ?? "Accounts"]), adapter: gw, rpc: svc },
    {
      bookingId: o.booking ?? emiBooking,
      customerId: cust,
      amount,
      paymentTypeId: mType,
      paymentModeId: mMode,
      instalmentId: o.instalment ?? null,
      idempotencyKey: o.key ?? randomUUID(),
    },
  );
const deliver = (w: { body: string; headers: Record<string, string> }) =>
  processWebhook({ adapter: gw, rpc: svc }, w.body, {
    signature: w.headers["x-razorpay-signature"],
    eventId: w.headers["x-razorpay-event-id"],
  });
const txn = async (id: string) =>
  (await one(
    "select status, review_reason, gateway_order_id, gateway_payment_id, verified_via, failure_code from pg_transactions where id = $1",
    [id],
  )) as {
    status: string;
    review_reason: string | null;
    gateway_order_id: string | null;
    gateway_payment_id: string | null;
    verified_via: string | null;
    failure_code: string | null;
  };
const audit = async (action: string) =>
  all("select * from audit_logs where action = $1 order by id", [action]);
const instState = async (id: string) =>
  (await one(
    "select status, paid_amount::text p, remaining_amount::text r from emi_instalment_state where id = $1",
    [id],
  )) as {
    status: string;
    p: string;
    r: string;
  };
/** The full happy path: order -> payer pays -> verified webhook posts. */
async function paidOrder(amount: number, o: { instalment?: string | null } = {}) {
  const co = await order(amount, o);
  const checkout = gw.attempt(co.orderId, "pay");
  const w = gw.webhookFor(checkout.paymentId);
  return { co, checkout, w };
}

beforeEach(async () => {
  db = await freshDb();
  gw = new FakeGateway();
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
  cust = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id) values ('Asha Verma', $1) returning id",
      [src],
    )
  ).rows[0].id;
  const sa = <T>(fn: (q: Q) => Promise<T>) =>
    asUser(db, ids["Sales Admin"], fn as never, { commit: true }) as Promise<T>;
  const book = async (no: string, plan: string | null) => {
    const id = await sa((q) =>
      q("select public.rpc_reserve_plot($1,$2) id", [no, cust]).then((r) => r.rows[0].id as string),
    );
    if (plan) await sa((q) => q("select public.rpc_confirm_booking($1, 2500, 0, $2)", [id, plan]));
    return id;
  };
  emiBooking = await book(await plot("P1"), "emi");
  fullBooking = await book(await plot("P2"), "full");
  reservedBooking = await book(await plot("P3"), null);
  const m = async (t: string, l: string) =>
    (
      await db.query<{ id: string }>(
        "insert into master_items (master_type, label) values ($1,$2) returning id",
        [t, l],
      )
    ).rows[0].id;
  mType = await m("payment_type", "ZZ-TEST Type");
  mMode = await m("payment_mode", "ZZ-TEST Online");
  await db.query(
    "update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'",
  );
  // an explicit schedule (the 3C way): 2 instalments, due in the future so nothing is "missed"
  await asAcc(
    (q) =>
      q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
        emiBooking,
        cust,
        JSON.stringify([
          { seq: 1, dueDate: day(30), amount: 300.25 },
          { seq: 2, dueDate: day(60), amount: 150 },
        ]),
      ]),
    { commit: true },
  );
  inst = (
    await all("select id from emi_instalments where booking_id = $1 order by seq", [emiBooking])
  ).map((r) => r.id as string);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db.close();
});

describe("3E-A foundation: nothing is created or changed by the migrations", () => {
  it("creates the two gateway tables empty, no order, no gateway payment, and leaves payment modes/types as the client's (CD-4)", async () => {
    const fresh = await freshDb();
    try {
      for (const t of [
        "pg_transactions",
        "pg_webhook_events",
        "payments",
        "ledger_entries",
        "receipts",
        "emi_allocations",
      ])
        expect(
          Number((await fresh.query<{ n: number }>(`select count(*)::int n from ${t}`)).rows[0].n),
          t,
        ).toBe(0);
      expect(
        (
          await fresh.query(
            "select 1 from master_items where master_type in ('payment_type','payment_mode')",
          )
        ).rows,
      ).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
  it("adds flag settings only (gateway off, test mode); no key / secret value exists in settings", async () => {
    const fresh = await freshDb();
    try {
      const rows = (
        await fresh.query<{ key: string; value: unknown }>(
          "select key, value from settings where key like 'payments.%' order by key",
        )
      ).rows;
      expect(rows).toEqual([
        { key: "payments.gateway_enabled", value: false },
        { key: "payments.gateway_mode", value: "test" },
      ]);
      expect(
        (
          await fresh.query(
            "select 1 from settings where key ~* 'secret|key_id|api_key|webhook|razorpay'",
          )
        ).rows,
      ).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
  it("releases the online_payments permission module", async () => {
    expect(
      (await one("select released from permission_modules where key = 'online_payments'")).released,
    ).toBe(true);
  });
  it("stores NUMERIC(14,2) money, derives paise (never a float), and has no column for signatures, secrets, payloads or card data", async () => {
    const cols = await all(
      "select table_name t, column_name c, data_type d from information_schema.columns where table_name in ('pg_transactions','pg_webhook_events')",
    );
    // the ONLY payload-related column is the SHA-256 of the raw body (evidence); the body, signature and secrets are not stored
    expect(
      cols
        .filter((r) =>
          /signature|secret|payload|body|card|raw|token|password|key_secret/i.test(String(r.c)),
        )
        .map((r) => r.c),
    ).toEqual(["payload_sha256"]);
    expect(cols.filter((r) => /real|double|float|money/i.test(String(r.d)))).toEqual([]);
    const amount = (
      await all(
        "select numeric_precision p, numeric_scale s from information_schema.columns where table_name='pg_transactions' and column_name='amount'",
      )
    )[0];
    expect(amount).toEqual({ p: 14, s: 2 });
    const co = await order(300.25, { instalment: inst[0] });
    expect(co.amountPaise).toBe(30025);
    expect(
      await one("select amount::text a, amount_paise::text p from pg_transactions where id = $1", [
        co.transactionId,
      ]),
    ).toEqual({ a: "300.25", p: "30025" });
  });
});

describe("order creation (signed-in, idempotent, no fee)", () => {
  it("Accounts creates an order: status created, gateway order attached once, amount exactly as requested (no fee), audited by the user", async () => {
    const before = await snap();
    const co = await order(1250.5);
    expect(co).toMatchObject({
      status: "created",
      replayed: false,
      currency: "INR",
      amountPaise: 125050,
      fake: true,
    });
    expect(co.orderId).toMatch(/^order_fake_/);
    expect(co.keyId).toBe("fake_key_id_local");
    expect(await txn(co.transactionId)).toMatchObject({
      status: "created",
      gateway_order_id: co.orderId,
      gateway_payment_id: null,
      verified_via: null,
    });
    expect(
      (await one("select amount::text a from pg_transactions where id = $1", [co.transactionId])).a,
    ).toBe("1250.50");
    expect(money(before, await snap())).toEqual(NOTHING);
    const a = await audit("pg_transactions.created");
    expect(a).toHaveLength(1);
    expect(a[0].actor_id).toBeTruthy();
  });
  it("order creation idempotency: the same key + details returns the SAME order and creates no second gateway order", async () => {
    const spy = vi.spyOn(gw, "createOrder");
    const key = randomUUID();
    const a = await order(100, { key });
    const b = await order(100, { key });
    expect(b).toMatchObject({ transactionId: a.transactionId, orderId: a.orderId, replayed: true });
    expect(await count("pg_transactions")).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("duplicate creation request with ANY different detail under the same key is refused", async () => {
    const key = randomUUID();
    await order(100, { key });
    await expect(order(101, { key })).rejects.toThrow(
      /already used for a different online payment/,
    );
    await expect(order(100, { key, instalment: inst[0] })).rejects.toThrow(
      /already used for a different online payment/,
    );
    expect(await count("pg_transactions")).toBe(1);
  });
  it("two simultaneous identical submissions end with exactly one order row and one gateway order id (as far as one connection can prove)", async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([order(100, { key }), order(100, { key })]);
    expect(a.transactionId).toBe(b.transactionId);
    expect(a.orderId).toBe(b.orderId);
    expect(await count("pg_transactions")).toBe(1);
  });
  it("the crash window is safe: a record with no gateway order yet is completed by a retry, never duplicated", async () => {
    const key = randomUUID();
    vi.spyOn(gw, "createOrder").mockRejectedValueOnce(new Error("gateway down"));
    await expect(order(100, { key })).rejects.toThrow(/gateway down/);
    expect((await one("select gateway_order_id g from pg_transactions")).g).toBeNull();
    const co = await order(100, { key });
    expect(co.orderId).toBeTruthy();
    expect(await count("pg_transactions")).toBe(1);
  });
  it("the gateway order id is attached once: a different id is refused and the first stays", async () => {
    const co = await order(100);
    await expect(
      svc("rpc_attach_gateway_order", { p_id: co.transactionId, p_order_id: "order_other" }),
    ).rejects.toThrow(/different gateway order/);
    expect((await txn(co.transactionId)).gateway_order_id).toBe(co.orderId);
    const again = (await svc("rpc_attach_gateway_order", {
      p_id: co.transactionId,
      p_order_id: co.orderId,
    })) as { replayed: boolean };
    expect(again.replayed).toBe(true);
  });
  it("refuses: gateway disabled, not test mode, reserved booking, other booking's instalment, instalment overpay, bad amounts, inactive masters", async () => {
    await expect(order(100, { booking: reservedBooking })).rejects.toThrow(/confirmed \(booked\)/);
    await expect(order(100, { instalment: inst[0], booking: fullBooking })).rejects.toThrow(
      /instalment not found/,
    );
    await expect(order(300.26, { instalment: inst[0] })).rejects.toThrow(
      /exceeds the amount still due/,
    );
    await expect(order(0)).rejects.toThrow(/greater than zero/);
    await expect(order(10.123)).rejects.toThrow(/at most 2 decimal/);
    await db.query("update master_items set is_active = false where id = $1", [mType]);
    await expect(order(10)).rejects.toThrow(/active Payment Type/);
    await db.query("update master_items set is_active = true where id = $1", [mType]);
    await db.query(
      "update settings set value = '\"live\"'::jsonb where key = 'payments.gateway_mode'",
    );
    await expect(order(10)).rejects.toThrow(/only test mode/);
    await db.query(
      "update settings set value = '\"test\"'::jsonb where key = 'payments.gateway_mode'",
    );
    await db.query(
      "update settings set value = 'false'::jsonb where key = 'payments.gateway_enabled'",
    );
    await expect(order(10)).rejects.toThrow(/not enabled/);
    expect(await count("pg_transactions")).toBe(0);
  });
  it("an order may target an instalment only EXPLICITLY, and no price / outstanding balance is consulted", async () => {
    const co = await order(100, { instalment: inst[0] });
    expect(
      (await one("select instalment_id i from pg_transactions where id = $1", [co.transactionId]))
        .i,
    ).toBe(inst[0]);
    // a booking-level order has no instalment and needs no schedule or price
    const co2 = await order(5000, { booking: fullBooking });
    expect(
      (await one("select instalment_id i from pg_transactions where id = $1", [co2.transactionId]))
        .i,
    ).toBeNull();
  });
});

describe("no money without a server-verified capture", () => {
  it("PENDING (authorised, not captured) creates no payment, ledger entry, receipt or allocation", async () => {
    const co = await order(100);
    const before = await snap();
    const ch = gw.attempt(co.orderId, "authorize");
    const r = await deliver(gw.webhookFor(ch.paymentId));
    expect(r.status).toBe(200);
    expect((await txn(co.transactionId)).status).toBe("pending");
    expect(money(before, await snap())).toEqual(NOTHING);
  });
  it("FAILED creates no financial rows and records the failure code only", async () => {
    const co = await order(100);
    const before = await snap();
    const ch = gw.attempt(co.orderId, "fail");
    await deliver(gw.webhookFor(ch.paymentId));
    expect(await txn(co.transactionId)).toMatchObject({
      status: "failed",
      failure_code: "FAKE_PAYMENT_FAILED",
      gateway_payment_id: null,
    });
    expect(money(before, await snap())).toEqual(NOTHING);
  });
  it("a browser callback ALONE never posts money, even with a perfectly valid checkout signature (capture not confirmed by the server)", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay"); // the payer paid ...
    vi.spyOn(gw, "fetchPayment").mockRejectedValue(new Error("gateway unreachable")); // ... but the server cannot confirm it
    vi.spyOn(console, "error").mockImplementation(() => {});
    const before = await snap();
    const r = await handleCheckoutCallback({ adapter: gw, rpc: svc }, ch);
    expect(r).toMatchObject({ confirmed: false, status: "pending" });
    expect((await txn(co.transactionId)).status).toBe("pending");
    expect(money(before, await snap())).toEqual(NOTHING);
  });
  it("a callback with an invalid checkout signature is refused and changes nothing at all", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay");
    const before = await snap();
    const rpc = vi.fn(svc);
    await expect(
      handleCheckoutCallback({ adapter: gw, rpc }, { ...ch, signature: "0".repeat(64) }),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_SIGNATURE" });
    expect(rpc).not.toHaveBeenCalled();
    expect(await snap()).toEqual(before);
    expect((await txn(co.transactionId)).status).toBe("created");
  });
  it("the checkout signature of a DIFFERENT order does not validate (signature binds order and payment)", async () => {
    const a = await order(100);
    const b = await order(100);
    const cha = gw.attempt(a.orderId, "pay");
    await expect(
      handleCheckoutCallback({ adapter: gw, rpc: svc }, { ...cha, orderId: b.orderId }),
    ).rejects.toMatchObject({ code: "INVALID_SIGNATURE" });
  });
});

describe("invalid webhook signatures: rejected with ZERO database writes", () => {
  it("wrong secret, altered body, missing header and malformed header are all refused before any database call, and nothing is logged but a safe line", async () => {
    const { w } = await paidOrder(100);
    const before = await snap();
    const rpc = vi.fn(svc);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sig = w.headers["x-razorpay-signature"];
    const cases: [string, string, string | null][] = [
      [
        "wrong secret",
        w.body,
        new FakeGateway(FAKE_KEY_SECRET, "another-test-secret").signWebhook(w.body),
      ],
      [
        "altered body",
        w.body.replace("captured", "capturex").replace('"amount":10000', '"amount":1'),
        sig,
      ],
      ["missing header", w.body, null],
      ["malformed header", w.body, "not-hex!!"],
      ["empty header", w.body, ""],
      ["truncated header", w.body, sig.slice(0, 32)],
    ];
    for (const [name, body, signature] of cases) {
      const r = await processWebhook({ adapter: gw, rpc }, body, { signature, eventId: "evt_x" });
      expect(r.status, name).toBe(400);
      expect(r.body.error?.code, name).toBe("INVALID_SIGNATURE");
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(await snap()).toEqual(before);
    const logged = warn.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logged).not.toContain(sig);
    expect(logged).not.toContain(w.body);
    expect(logged).not.toContain(FAKE_WEBHOOK_SECRET);
  });
  it("a correctly signed but malformed / oversized body is refused without a database call", async () => {
    const rpc = vi.fn(svc);
    const bad = "{not json";
    expect(
      (
        await processWebhook({ adapter: gw, rpc }, bad, {
          signature: gw.signWebhook(bad),
          eventId: "evt_1",
        })
      ).status,
    ).toBe(400);
    const big = JSON.stringify({ event: "payment.captured", pad: "x".repeat(300_000) });
    expect(
      (
        await processWebhook({ adapter: gw, rpc }, big, {
          signature: gw.signWebhook(big),
          eventId: "evt_2",
        })
      ).status,
    ).toBe(413);
    const ok = JSON.stringify({ event: "payment.captured" });
    expect(
      (
        await processWebhook({ adapter: gw, rpc }, ok, {
          signature: gw.signWebhook(ok),
          eventId: "bad id!",
        })
      ).status,
    ).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("the signature is checked over the RAW body bytes: re-serialised JSON with the same content does not verify", async () => {
    const { w } = await paidOrder(100);
    const reserialised = JSON.stringify(JSON.parse(w.body), null, 2);
    const r = await processWebhook({ adapter: gw, rpc: svc }, reserialised, {
      signature: w.headers["x-razorpay-signature"],
      eventId: w.headers["x-razorpay-event-id"],
    });
    expect(r.status).toBe(400);
  });
});

describe("successful capture: exactly one payment, ledger entry, receipt (and allocation) through the SHARED core", () => {
  it("a verified webhook posts a booking-level payment: gateway source, linked order, receipt, ledger, success; receipt issued by the order's creator", async () => {
    const { co, checkout, w } = await paidOrder(2500.75, {});
    const before = await snap();
    const r = await deliver(w);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ outcome: "posted", status: "success", replayed: false });
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
    const t = await txn(co.transactionId);
    expect(t).toMatchObject({
      status: "success",
      gateway_payment_id: checkout.paymentId,
      verified_via: "webhook",
      review_reason: null,
    });
    const p = await one(
      "select amount::text a, source, pg_transaction_id, txn_ref, collected_by, payment_date::text d, payment_type_id, payment_mode_id from payments",
    );
    expect(p).toMatchObject({
      a: "2500.75",
      source: "gateway",
      pg_transaction_id: co.transactionId,
      txn_ref: checkout.paymentId,
      collected_by: ids["Accounts"],
      d: "2023-11-15", // 1_700_000_000 s is 2023-11-14 22:13 UTC = 15 Nov in India
      payment_type_id: mType,
      payment_mode_id: mMode,
    });
    expect(
      await one("select amount::text a, entry_type, source_type from ledger_entries"),
    ).toMatchObject({ a: "2500.75", entry_type: "payment", source_type: "payment" });
    const rc = await one("select receipt_no, issued_by, origin, numbering_scheme from receipts");
    expect(rc).toMatchObject({
      receipt_no: "DEV-RCPT-000001",
      issued_by: ids["Accounts"],
      origin: "payment",
      numbering_scheme: "dev-placeholder-v1",
    });
    expect(
      await one("select snapshot->>'collected_by' c, snapshot->>'payment_mode' m from receipts"),
    ).toMatchObject({ m: "ZZ-TEST Online" });
    expect(await count("emi_allocations")).toBe(0);
    expect(
      await one("select outcome, reason_code, pg_transaction_id from pg_webhook_events"),
    ).toEqual({ outcome: "posted", reason_code: null, pg_transaction_id: co.transactionId });
  });
});

describe("duplicates, replays and races (one Razorpay payment -> at most one CRM payment)", () => {
  it("a duplicate webhook (same event id) is recognised and writes nothing", async () => {
    const { co, w } = await paidOrder(100);
    await deliver(w);
    const before = await snap();
    const r = await deliver(w);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ duplicate: true, outcome: "posted" });
    expect(await snap()).toEqual(before);
    expect(await count("pg_webhook_events")).toBe(1);
    expect((await txn(co.transactionId)).status).toBe("success");
  });
  it("a repeated webhook with a DIFFERENT event id for the same payment is a replay: no new payment, ledger entry, receipt or number", async () => {
    const { checkout, w } = await paidOrder(100);
    await deliver(w);
    const before = await snap();
    const again = gw.webhookFor(checkout.paymentId, { eventId: "evt_retry_2" });
    const r = await deliver(again);
    expect(r.body.data).toMatchObject({ outcome: "posted", replayed: true });
    expect(money(before, await snap())).toEqual(NOTHING);
  });
  it("two deliveries submitted together (as far as one connection can prove) still create exactly one payment, ledger entry and receipt", async () => {
    const { checkout, w } = await paidOrder(100);
    const before = await snap();
    const [a, b] = await Promise.all([
      deliver(w),
      deliver(gw.webhookFor(checkout.paymentId, { eventId: "evt_parallel" })),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
    expect(await count("payments")).toBe(1);
  });
  it("WEBHOOK BEFORE CALLBACK: the webhook posts; the late browser callback finds it already posted and creates nothing", async () => {
    const { co, checkout, w } = await paidOrder(100);
    await deliver(w);
    const before = await snap();
    const r = await handleCheckoutCallback({ adapter: gw, rpc: svc }, checkout);
    expect(r).toMatchObject({ confirmed: true, outcome: "posted", replayed: true });
    expect(money(before, await snap())).toEqual(NOTHING);
    expect((await txn(co.transactionId)).verified_via).toBe("webhook");
  });
  it("CALLBACK BEFORE WEBHOOK (attempt authorised): callback -> pending, then the verified webhook posts once", async () => {
    const co = await order(100);
    const auth = gw.attempt(co.orderId, "authorize", { paymentId: "pay_fake_late" });
    await handleCheckoutCallback({ adapter: gw, rpc: svc }, auth);
    expect((await txn(co.transactionId)).status).toBe("pending");
    const before = await snap();
    gw.attempt(co.orderId, "pay", { paymentId: "pay_fake_late" }); // the gateway captures it
    const r = await deliver(gw.webhookFor("pay_fake_late"));
    expect(r.body.data).toMatchObject({ outcome: "posted", replayed: false });
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
  });
  it("CALLBACK THAT THE SERVER CAN CONFIRM (server-to-server fetch says captured) posts once with verified_via = server_fetch; the later webhook is a replay", async () => {
    const { co, checkout, w } = await paidOrder(100);
    const before = await snap();
    const r = await handleCheckoutCallback({ adapter: gw, rpc: svc }, checkout);
    expect(r).toMatchObject({ confirmed: true, outcome: "posted", replayed: false });
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
    expect((await txn(co.transactionId)).verified_via).toBe("server_fetch");
    const mid = await snap();
    await deliver(w);
    expect(money(mid, await snap())).toEqual(NOTHING);
    // and the callback itself is idempotent
    await handleCheckoutCallback({ adapter: gw, rpc: svc }, checkout);
    expect(money(mid, await snap())).toEqual(NOTHING);
  });
  it("a repeated callback records the pending transition once (one audit event)", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "authorize");
    await handleCheckoutCallback({ adapter: gw, rpc: svc }, ch);
    await handleCheckoutCallback({ adapter: gw, rpc: svc }, ch);
    expect(
      (await audit("pg.status_changed")).filter(
        (a) => (a.after as { to: string }).to === "pending",
      ),
    ).toHaveLength(1);
  });
  it("a LATE SUCCESS after a failed attempt on the same order is accepted (failed -> success) and posted once", async () => {
    const co = await order(100);
    await deliver(gw.webhookFor(gw.attempt(co.orderId, "fail").paymentId));
    expect((await txn(co.transactionId)).status).toBe("failed");
    const before = await snap();
    await deliver(gw.webhookFor(gw.attempt(co.orderId, "pay").paymentId));
    expect((await txn(co.transactionId)).status).toBe("success");
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
  });
  it("PAYMENT-ID MISMATCH: a DIFFERENT gateway payment captured on an already-posted order is never posted; the order keeps its winning payment", async () => {
    const { co, checkout, w } = await paidOrder(100);
    await deliver(w);
    const before = await snap();
    const second = gw.attempt(co.orderId, "pay");
    const r = await deliver(gw.webhookFor(second.paymentId));
    expect(r.body.data).toMatchObject({
      outcome: "needs_review",
      status: "success",
      reason: "second_payment_for_order",
    });
    expect(money(before, await snap())).toEqual(NOTHING);
    expect((await txn(co.transactionId)).gateway_payment_id).toBe(checkout.paymentId);
    expect(
      await one(
        "select outcome, reason_code from pg_webhook_events order by received_at desc limit 1",
      ),
    ).toEqual({
      outcome: "needs_review",
      reason_code: "second_payment_for_order",
    });
  });
  it("a payment id already used by one order cannot win a second order (unique winning payment id)", async () => {
    const a = await order(100);
    const b = await order(100);
    gw.attempt(a.orderId, "pay", { paymentId: "pay_shared" });
    await deliver(gw.webhookFor("pay_shared"));
    gw.attempt(b.orderId, "pay", { paymentId: "pay_shared" });
    await expect(deliver(gw.webhookFor("pay_shared"))).rejects.toThrow(
      /duplicate key|pg_transactions_payment_idx|payments_pg_transaction/i,
    );
    expect((await txn(b.transactionId)).status).toBe("created");
  });
  it("an event for an unknown order is recorded as evidence and creates nothing", async () => {
    const before = await snap();
    const ghost = new FakeGateway();
    const o = await ghost.createOrder({ receipt: "x", amountPaise: 100, currency: "INR" });
    const p = ghost.attempt(o.orderId, "pay");
    const w = ghost.webhookFor(p.paymentId);
    const r = await processWebhook({ adapter: ghost, rpc: svc }, w.body, {
      signature: w.headers["x-razorpay-signature"],
      eventId: w.headers["x-razorpay-event-id"],
    });
    expect(r.body.data).toMatchObject({ outcome: "unknown_order" });
    expect(money(before, await snap())).toEqual(NOTHING);
    expect(await count("pg_webhook_events")).toBe(1);
  });
  it("a signed event we do not act on (order.paid) is stored as ignored and changes nothing", async () => {
    const { co, checkout } = await paidOrder(100);
    const w = gw.webhookFor(checkout.paymentId, { event: "order.paid" });
    const before = await snap();
    const r = await deliver(w);
    expect(r.body.data).toMatchObject({ outcome: "ignored", status: "created" });
    expect(money(before, await snap())).toEqual(NOTHING);
    expect((await txn(co.transactionId)).status).toBe("created");
  });
  it("an order already created is still processed after the gateway is switched off (the flag gates NEW orders only)", async () => {
    const { w } = await paidOrder(100);
    await db.query(
      "update settings set value = 'false'::jsonb where key = 'payments.gateway_enabled'",
    );
    const before = await snap();
    await deliver(w);
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
  });
});

describe("explicit EMI integration (no automatic / FIFO allocation)", () => {
  it("an instalment order posts ONE payment, ONE ledger entry, ONE receipt and ONE allocation to THAT instalment; partial then completion", async () => {
    const part = await paidOrder(100, { instalment: inst[0] });
    let before = await snap();
    await deliver(part.w);
    expect(money(before, await snap())).toEqual(ONE_EMI_PAYMENT);
    expect(await instState(inst[0])).toMatchObject({ status: "partial", p: "100.00", r: "200.25" });
    expect(await instState(inst[1])).toMatchObject({ p: "0.00" }); // the other instalment is untouched
    expect((await one("select instalment_id i, amount::text a from emi_allocations")).i).toBe(
      inst[0],
    );

    const rest = await paidOrder(200.25, { instalment: inst[0] });
    before = await snap();
    await deliver(rest.w);
    expect(money(before, await snap())).toEqual(ONE_EMI_PAYMENT);
    expect(await instState(inst[0])).toMatchObject({ status: "paid", p: "300.25", r: "0.00" });
    expect(await count("emi_allocations")).toBe(2);
    expect(await count("payments")).toBe(2);
  });
  it("a booking-level order creates NO allocation and no instalment is touched", async () => {
    const { w } = await paidOrder(100);
    await deliver(w);
    expect(await count("emi_allocations")).toBe(0);
  });
  it("OVER-ALLOCATION at posting time (instalment paid meanwhile) -> needs_review, and NO financial row, receipt number or allocation", async () => {
    const co = await order(300.25, { instalment: inst[0] });
    const ch = gw.attempt(co.orderId, "pay");
    // meanwhile Accounts pays the whole instalment by hand
    await asAcc(
      (q) =>
        q("select public.rpc_record_payment($1,$2,300.25,$3,$4,'MANUAL',$5,$6,$7)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          randomUUID(),
          inst[0],
        ]),
      { commit: true },
    );
    const before = await snap();
    const r = await deliver(gw.webhookFor(ch.paymentId));
    expect(r.body.data).toMatchObject({
      outcome: "needs_review",
      reason: "instalment_not_payable",
    });
    expect(money(before, await snap())).toEqual(NOTHING);
    expect(await txn(co.transactionId)).toMatchObject({
      status: "needs_review",
      review_reason: "instalment_not_payable",
      gateway_payment_id: null,
      verified_via: null,
    });
    expect(await instState(inst[0])).toMatchObject({ status: "paid", p: "300.25" });
  });
  it("ROLLBACK PROOF: when the shared core itself refuses mid-way (payment type deactivated after the order), payment, ledger, receipt, number and allocation all roll back", async () => {
    const co = await order(100, { instalment: inst[0] });
    const ch = gw.attempt(co.orderId, "pay");
    await db.query("update master_items set is_active = false where id = $1", [mType]);
    const before = await snap();
    const r = await deliver(gw.webhookFor(ch.paymentId));
    expect(r.body.data).toMatchObject({ outcome: "needs_review", reason: "posting_refused" });
    expect(money(before, await snap())).toEqual(NOTHING); // counter unchanged: the receipt number was NOT consumed
    expect((await txn(co.transactionId)).status).toBe("needs_review");
  });
});

describe("needs_review: a captured payment the CRM cannot safely post (NO financial rows, no recovery invented)", () => {
  const expectReview = async (
    co: { transactionId: string },
    reason: string,
    before: Snap,
    r: { body: { data?: unknown } },
  ) => {
    expect(r.body.data).toMatchObject({ outcome: "needs_review", reason });
    expect(money(before, await snap())).toEqual(NOTHING);
    expect(await txn(co.transactionId)).toMatchObject({
      status: "needs_review",
      review_reason: reason,
      gateway_payment_id: null,
      verified_via: null,
    });
    expect(
      (await audit("pg.status_changed")).some(
        (a) =>
          (a.after as { to?: string; reason?: string }).to === "needs_review" &&
          (a.after as { reason?: string }).reason === reason,
      ),
    ).toBe(true);
  };
  it("amount mismatch (gateway reports a different amount)", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay", { amountPaise: 9999 });
    const before = await snap();
    await expectReview(co, "amount_mismatch", before, await deliver(gw.webhookFor(ch.paymentId)));
  });
  it("currency mismatch (not INR)", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay", { currency: "USD" });
    const before = await snap();
    await expectReview(co, "currency_mismatch", before, await deliver(gw.webhookFor(ch.paymentId)));
  });
  it("mode mismatch (the order was test, the gateway mode setting is no longer)", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay");
    await db.query(
      "update settings set value = '\"live\"'::jsonb where key = 'payments.gateway_mode'",
    );
    const before = await snap();
    await expectReview(co, "mode_mismatch", before, await deliver(gw.webhookFor(ch.paymentId)));
  });
  it("booking no longer eligible (not 'booked' any more, e.g. a late success after the booking changed state)", async () => {
    const co = await order(100, { booking: fullBooking });
    const ch = gw.attempt(co.orderId, "pay");
    // the booking lifecycle guard has no 'booked -> other' path today (3D owns cancellation), so the state is forced as the owner for this test only
    await db.query("alter table bookings disable trigger bookings_a_guard");
    await db.query(
      "update bookings set status = 'released', booked_at = null, released_at = now() where id = $1",
      [fullBooking],
    );
    await db.query("alter table bookings enable trigger bookings_a_guard");
    const before = await snap();
    await expectReview(
      co,
      "booking_not_eligible",
      before,
      await deliver(gw.webhookFor(ch.paymentId)),
    );
  });
  it("needs_review is TERMINAL in 3E: a later valid capture, failure or pending event cannot change it or post money", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay", { amountPaise: 1 });
    await deliver(gw.webhookFor(ch.paymentId));
    const before = await snap();
    const ok = gw.attempt(co.orderId, "pay"); // a correct capture arrives afterwards
    const r = await deliver(gw.webhookFor(ok.paymentId));
    expect(r.body.data).toMatchObject({ outcome: "needs_review", reason: "amount_mismatch" });
    await deliver(gw.webhookFor(gw.attempt(co.orderId, "fail").paymentId));
    await deliver(gw.webhookFor(gw.attempt(co.orderId, "authorize").paymentId));
    expect(money(before, await snap())).toEqual(NOTHING);
    expect((await txn(co.transactionId)).status).toBe("needs_review");
  });
  it("a failure event for an already-successful order is ignored, not applied", async () => {
    const { co, w } = await paidOrder(100);
    await deliver(w);
    const fail = gw.attempt(co.orderId, "fail");
    const r = await deliver(gw.webhookFor(fail.paymentId));
    expect(r.body.data).toMatchObject({ outcome: "ignored", status: "success" });
    expect((await txn(co.transactionId)).status).toBe("success");
  });
});

describe("state machine and immutability (even for the table owner)", () => {
  it("illegal transitions, edits of the intent, a second order id and removal are refused", async () => {
    const co = await order(100);
    const id = co.transactionId;
    await expectDbError(
      db.query("update pg_transactions set amount = 1 where id = $1", [id]),
      /cannot be changed/,
    );
    await expectDbError(
      db.query("update pg_transactions set booking_id = $2 where id = $1", [id, fullBooking]),
      /cannot be changed/,
    );
    await expectDbError(
      db.query("update pg_transactions set gateway_order_id = 'order_other' where id = $1", [id]),
      /set once/,
    );
    await expectDbError(
      db.query("delete from pg_transactions where id = $1", [id]),
      /cannot be removed/,
    );
    await expectDbError(db.query("truncate pg_transactions"), /financial records|cannot/i);
    await expectDbError(
      db.query("update pg_transactions set status = 'success' where id = $1", [id]),
      /check|violates/i,
    ); // success needs payment id + proof
    await db.query("update pg_transactions set status = 'pending' where id = $1", [id]);
    await expectDbError(
      db.query("update pg_transactions set status = 'created' where id = $1", [id]),
      /cannot change from pending to created/,
    );
    await db.query(
      "update pg_transactions set status = 'failed', failure_code = 'X' where id = $1",
      [id],
    );
    await db.query("update pg_transactions set status = 'pending' where id = $1", [id]); // failed -> pending is a legal retry
  });
  it("success and needs_review are final: no further change of status, proof or reason", async () => {
    const { co, w } = await paidOrder(100);
    await deliver(w);
    await expectDbError(
      db.query(
        "update pg_transactions set status = 'pending', gateway_payment_id = null, verified_via = null where id = $1",
        [co.transactionId],
      ),
      /set once|finalised|cannot change from success/,
    );
    await expectDbError(
      db.query("update pg_transactions set gateway_payment_id = 'pay_other' where id = $1", [
        co.transactionId,
      ]),
      /set once/,
    );
    const bad = await order(100);
    await deliver(gw.webhookFor(gw.attempt(bad.orderId, "pay", { amountPaise: 5 }).paymentId));
    await expectDbError(
      db.query("update pg_transactions set status = 'success' where id = $1", [bad.transactionId]),
      /check|cannot change from needs_review/i,
    );
  });
  it("a gateway payment row must point at its order and a manual payment must not; one payment per order (unique)", async () => {
    const { co, w } = await paidOrder(100);
    await deliver(w);
    const p = await one("select * from payments");
    await expectDbError(
      db.query("update payments set pg_transaction_id = null where id = $1", [p.id]),
      /financial records cannot be changed/,
    );
    await expectDbError(
      db.query(
        "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by, source) values ($1,$2,5,$3,$4,$5,$6,$7,'gateway')",
        [emiBooking, cust, mType, mMode, day(0), randomUUID(), ids["Accounts"]],
      ),
      /payments_gateway_link_check/,
    );
    await expectDbError(
      db.query(
        "insert into payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, payment_date, idempotency_key, collected_by, source, pg_transaction_id) values ($1,$2,5,$3,$4,$5,$6,$7,'manual',$8)",
        [emiBooking, cust, mType, mMode, day(0), randomUUID(), ids["Accounts"], co.transactionId],
      ),
      /payments_gateway_link_check/,
    );
    expect(await count("payments")).toBe(1);
  });
  it("webhook events are append-only", async () => {
    const { w } = await paidOrder(100);
    await deliver(w);
    await expectDbError(
      db.query("update pg_webhook_events set outcome = 'ignored'"),
      /financial records cannot be changed/,
    );
    await expectDbError(
      db.query("delete from pg_webhook_events"),
      /financial records cannot be changed/,
    );
    await expectDbError(
      db.query("truncate pg_webhook_events"),
      /financial records cannot be changed/,
    );
  });
});

describe("RLS, grants and least privilege", () => {
  it("anon has no access to the gateway tables or functions", async () => {
    await denied("anon", null, "select * from pg_transactions");
    await denied("anon", null, "select * from pg_webhook_events");
    await denied("anon", null, "select public.rpc_create_gateway_order($1,$2,1,$3,$4,$5,null)", [
      emiBooking,
      cust,
      mType,
      mMode,
      randomUUID(),
    ]);
    await denied(
      "anon",
      null,
      "select public.rpc_apply_gateway_event(null,null,'o','p','captured',1,'INR',null,'webhook',null,null)",
    );
  });
  it("END USERS cannot read webhook events, cannot write either gateway table, and cannot execute the service-only functions", async () => {
    const sa = ids["Super Admin"];
    await denied("authenticated", sa, "select * from pg_webhook_events");
    await denied(
      "authenticated",
      sa,
      "insert into pg_transactions (booking_id, customer_id, amount, mode, payment_type_id, payment_mode_id, idempotency_key, created_by) values ($1,$2,1,'test',$3,$4,$5,$6)",
      [emiBooking, cust, mType, mMode, randomUUID(), sa],
    );
    await denied("authenticated", sa, "update pg_transactions set status = 'failed'");
    await denied("authenticated", sa, "delete from pg_transactions");
    await denied(
      "authenticated",
      sa,
      "insert into pg_webhook_events (event_id, event_type, payload_sha256, outcome) values ('e','t',repeat('a',64),'ignored')",
    );
    await denied("authenticated", sa, "select public.rpc_attach_gateway_order($1,'x')", [
      randomUUID(),
    ]);
    await denied("authenticated", sa, "select public.rpc_gateway_note_checkout('x')");
    await denied(
      "authenticated",
      sa,
      "select public.rpc_apply_gateway_event(null,null,'o','p','captured',1,'INR',null,'webhook',null,null)",
    );
    await denied("authenticated", sa, "select public.rpc_audit_pg_recheck($1,$2,'x')", [
      sa,
      randomUUID(),
    ]);
    await denied(
      "authenticated",
      ids["Accounts"],
      "select public.rpc_apply_gateway_event(null,null,'o','p','captured',1,'INR',null,'webhook',null,null)",
    );
  });
  it("the shared posting core is not callable by any client role", async () => {
    for (const role of ["authenticated", "anon"] as const)
      await denied(
        role,
        ids["Accounts"],
        "select app.post_payment($1,$2,$3,1,$4,$5,'x',$6,$7,null,null,false)",
        [ids["Accounts"], emiBooking, cust, mType, mMode, day(0), randomUUID()],
      );
  });
  it("service role can execute the service-only functions", async () => {
    const co = await order(100);
    await expect(
      svc("rpc_gateway_note_checkout", { p_order_id: co.orderId }),
    ).resolves.toMatchObject({ found: true });
  });
  it("visibility of gateway transactions: Super Admin / Accounts / Management / Sales Admin see all; Advisor / Investor / Customer see none", async () => {
    await order(100);
    const seen = async (role: string) =>
      (await asRole(role, (q) => q("select id from pg_transactions"))).rows.length;
    for (const r of ["Super Admin", "Accounts", "Management", "Sales Admin"])
      expect(await seen(r), r).toBe(1);
    for (const r of ["Property Advisor", "Investor", "Customer"]) expect(await seen(r), r).toBe(0);
  });
  it("only the manual-payment gate may start an online payment: Management, Sales Admin (view only), Advisor, Investor, Customer are refused; nothing is written", async () => {
    for (const role of ["Management", "Sales Admin", "Property Advisor", "Investor", "Customer"])
      await expect(order(100, { by: role }), role).rejects.toThrow(
        /not allowed to start online payments/,
      );
    expect(await count("pg_transactions")).toBe(0);
  });
  it("a holder of accounts.add whose scope is not 'all', or without online_payments.view, fails closed", async () => {
    await db.query(
      "update role_permissions set data_scope = 'own' where role_id = (select id from roles where name = 'Accounts') and module_key = 'accounts'",
    );
    await expect(order(100)).rejects.toThrow(/not allowed to start online payments/);
    await db.query(
      "update role_permissions set data_scope = 'all' where role_id = (select id from roles where name = 'Accounts') and module_key = 'accounts'",
    );
    await db.query(
      "update role_permissions set can_view = false where role_id = (select id from roles where name = 'Accounts') and module_key = 'online_payments'",
    );
    await expect(order(100)).rejects.toThrow(/not allowed to start online payments/);
  });
  it("an instalment order additionally needs emi.add with scope all", async () => {
    await db.query(
      "update role_permissions set can_add = false where role_id = (select id from roles where name = 'Accounts') and module_key = 'emi'",
    );
    await expect(order(100, { instalment: inst[0] })).rejects.toThrow(
      /apply a payment to an EMI instalment/,
    );
  });
  it("rpc_record_payment keeps its signature, defaults and grants (authenticated only; anon / public cannot execute)", async () => {
    const f = await one(
      "select pg_get_function_arguments(p.oid) args, p.pronargs n, p.pronargdefaults d, p.prosecdef sd from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'rpc_record_payment'",
    );
    expect(f).toMatchObject({ n: 9, d: 1, sd: true });
    expect(String(f.args)).toMatch(
      /p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid, p_txn_ref text, p_payment_date date, p_idempotency_key uuid, p_instalment_id uuid DEFAULT NULL/,
    );
    const g = await one(
      "select has_function_privilege('authenticated','public.rpc_record_payment(uuid,uuid,numeric,uuid,uuid,text,date,uuid,uuid)','execute') a, has_function_privilege('anon','public.rpc_record_payment(uuid,uuid,numeric,uuid,uuid,text,date,uuid,uuid)','execute') n",
    );
    expect(g).toEqual({ a: true, n: false });
  });
});

describe("manual payment regression (the shared core changed nothing for manual payments)", () => {
  it("the existing 8-argument call still works, creates source 'manual' with no gateway link, and is idempotent", async () => {
    const key = randomUUID();
    const before = await snap();
    const r1 = await asAcc(
      (q) =>
        q("select public.rpc_record_payment($1,$2,150.5,$3,$4,'CASH-1',$5,$6) r", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          key,
        ]).then((x) => x.rows[0].r as { id: string; replayed: boolean; receipt_no: string }),
      { commit: true },
    );
    expect(r1.replayed).toBe(false);
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
    expect(await one("select source, pg_transaction_id, collected_by from payments")).toEqual({
      source: "manual",
      pg_transaction_id: null,
      collected_by: ids["Accounts"],
    });
    expect((await one("select issued_by from receipts")).issued_by).toBe(ids["Accounts"]);
    const mid = await snap();
    const r2 = await asAcc(
      (q) =>
        q("select public.rpc_record_payment($1,$2,150.5,$3,$4,'CASH-1',$5,$6) r", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          key,
        ]).then((x) => x.rows[0].r as { id: string; replayed: boolean }),
      { commit: true },
    );
    expect(r2).toMatchObject({ id: r1.id, replayed: true });
    expect(money(mid, await snap())).toEqual(NOTHING);
    await expect(
      asAcc((q) =>
        q("select public.rpc_record_payment($1,$2,151,$3,$4,'CASH-1',$5,$6)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          key,
        ]),
      ),
    ).rejects.toThrow(/already used for a different payment/);
  });
  it("the optional explicit EMI argument still works for manual payments, with its permission check and over-allocation rollback", async () => {
    const before = await snap();
    await asAcc(
      (q) =>
        q("select public.rpc_record_payment($1,$2,100,$3,$4,'M',$5,$6,$7)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          randomUUID(),
          inst[0],
        ]),
      { commit: true },
    );
    expect(money(before, await snap())).toEqual(ONE_EMI_PAYMENT);
    const mid = await snap();
    await expect(
      asAcc((q) =>
        q("select public.rpc_record_payment($1,$2,300,$3,$4,'M',$5,$6,$7)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          randomUUID(),
          inst[0],
        ]),
      ),
    ).rejects.toThrow(/exceeds the amount still due/);
    expect(money(mid, await snap())).toEqual(NOTHING);
    await expect(
      asRole("Sales Admin", (q) =>
        q("select public.rpc_record_payment($1,$2,1,$3,$4,'M',$5,$6)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          randomUUID(),
        ]),
      ),
    ).rejects.toThrow(/not allowed to record payments/);
  });
  it("receipt numbering stays gapless and shared across manual and gateway payments; a refused posting never consumes a number", async () => {
    await asAcc(
      (q) =>
        q("select public.rpc_record_payment($1,$2,10,$3,$4,'M1',$5,$6)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          randomUUID(),
        ]),
      { commit: true },
    );
    const g = await paidOrder(20);
    await deliver(g.w);
    const bad = await order(30);
    await deliver(gw.webhookFor(gw.attempt(bad.orderId, "pay", { amountPaise: 1 }).paymentId)); // refused: no number consumed
    await asAcc(
      (q) =>
        q("select public.rpc_record_payment($1,$2,40,$3,$4,'M2',$5,$6)", [
          emiBooking,
          cust,
          mType,
          mMode,
          day(0),
          randomUUID(),
        ]),
      { commit: true },
    );
    expect(
      (await all("select receipt_no from receipts order by receipt_seq")).map((r) => r.receipt_no),
    ).toEqual(["DEV-RCPT-000001", "DEV-RCPT-000002", "DEV-RCPT-000003"]);
    expect((await one("select last_seq::int n from receipt_counters")).n).toBe(3);
  });
  it("a payment cannot exist without its ledger entry and receipt, for gateway payments too (every committed gateway payment has both)", async () => {
    const { w } = await paidOrder(100);
    await deliver(w);
    expect(
      await all(
        "select p.id from payments p where not exists (select 1 from ledger_entries l where l.source_id = p.id) or not exists (select 1 from receipts r where r.payment_id = p.id)",
      ),
    ).toEqual([]);
  });
});

describe("audit and secret hygiene", () => {
  it("records order creation (actor), status changes and the posted payment as explicit system events; one each, no replays", async () => {
    const { co, w } = await paidOrder(100);
    await deliver(w);
    await deliver(w);
    expect(await audit("pg_transactions.created")).toHaveLength(1);
    const posted = await audit("pg.payment_posted");
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      actor_id: null,
      entity_type: "pg_transactions",
      entity_id: co.transactionId,
    });
    expect(posted[0].after).toMatchObject({ amount: 100, via: "webhook" });
    expect((posted[0].after as { payment_id: string }).payment_id).toBe(
      (await one("select id from payments")).id,
    );
    // the row-change audit of payments / ledger / receipts has no signed-in actor for a server posting, so the explicit event above is its record
    expect(await audit("payments.created")).toHaveLength(0);
  });
  it("records the failed / needs_review / pending transitions explicitly, and a re-check with the signed-in user", async () => {
    const co = await order(100);
    await deliver(gw.webhookFor(gw.attempt(co.orderId, "fail").paymentId));
    await deliver(gw.webhookFor(gw.attempt(co.orderId, "authorize").paymentId));
    const ev = (await audit("pg.status_changed")).map(
      (a) => a.after as { from: string; to: string; via: string },
    );
    expect(ev).toEqual([
      expect.objectContaining({ from: "created", to: "failed", via: "webhook" }),
      expect.objectContaining({ from: "failed", to: "pending", via: "webhook" }),
    ]);
    await svc("rpc_audit_pg_recheck", {
      p_actor: ids["Accounts"],
      p_pg_transaction_id: co.transactionId,
      p_result: "no_change",
    });
    expect((await audit("pg.rechecked"))[0]).toMatchObject({
      actor_id: ids["Accounts"],
      entity_id: co.transactionId,
    });
  });
  it("NO secret, signature, raw body, payload or key appears in any gateway row, audit row or the settings", async () => {
    const { co, checkout, w } = await paidOrder(100);
    await deliver(w);
    await handleCheckoutCallback({ adapter: gw, rpc: svc }, checkout);
    const sig = w.headers["x-razorpay-signature"];
    const dump = [
      ...(await all("select to_jsonb(t)::text s from pg_transactions t")),
      ...(await all("select to_jsonb(e)::text s from pg_webhook_events e")),
      ...(await all("select to_jsonb(a)::text s from audit_logs a")),
      ...(await all("select to_jsonb(s)::text s from settings s")),
      ...(await all("select to_jsonb(r)::text s from receipts r")),
    ]
      .map((r) => r.s)
      .join("\n");
    for (const needle of [
      sig,
      checkout.signature,
      w.body,
      FAKE_WEBHOOK_SECRET,
      FAKE_KEY_SECRET,
      "x-razorpay",
      "error_code",
    ])
      expect(dump, needle).not.toContain(needle);
    expect(dump).not.toMatch(/"payload"|card|vpa|upi@|contact|"email"/i);
    // the event stores only the SHA-256 of the body, which is not the body
    expect((await one("select payload_sha256 h from pg_webhook_events")).h).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(co.transactionId).toBeTruthy();
  });
  it("the audit guard still refuses credentials / links / paths in metadata and unknown actions", async () => {
    await expectDbError(
      db.query(
        "select app.write_audit('pg.status_changed', null, null, 'success', 'pg_transactions', 'x', '{\"secret\":\"1\"}'::jsonb, null, null)",
      ),
      /must not contain credentials/,
    );
    await expectDbError(
      db.query(
        "select app.write_audit('pg.something_else', null, null, 'success', 'pg_transactions', 'x', null, null, null)",
      ),
      /unsupported audit action/,
    );
  });
});

describe("reconciliation re-check (server asks the gateway; nothing is taken from the browser)", () => {
  const readFromDb = async (id: string) => {
    const r = await txn(id);
    return { status: r.status as "created", gatewayOrderId: r.gateway_order_id };
  };
  it("a pending order whose capture the gateway now confirms is posted once by the re-check, and re-checking again changes nothing", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "authorize", { paymentId: "pay_fake_recheck" });
    await handleCheckoutCallback({ adapter: gw, rpc: svc }, ch);
    gw.attempt(co.orderId, "pay", { paymentId: "pay_fake_recheck" });
    const before = await snap();
    const r1 = await recheckTransaction(
      { db: null as never, adapter: gw, rpc: svc, read: readFromDb },
      co.transactionId,
      ids["Accounts"],
    );
    expect(r1).toMatchObject({ status: "success", changed: true });
    expect(money(before, await snap())).toEqual(ONE_PAYMENT);
    const mid = await snap();
    const r2 = await recheckTransaction(
      { db: null as never, adapter: gw, rpc: svc, read: readFromDb },
      co.transactionId,
      ids["Accounts"],
    );
    expect(r2).toMatchObject({ status: "success", changed: false });
    expect(money(mid, await snap())).toEqual(NOTHING);
    expect(await audit("pg.rechecked")).toHaveLength(2);
  });
  it("applyGatewayPayment ignores a payment the gateway only 'created' and never posts it", async () => {
    const co = await order(100);
    const r = await applyGatewayPayment(svc, {
      paymentId: "pay_x",
      orderId: co.orderId,
      status: "created",
      amountPaise: 10000,
      currency: "INR",
      capturedAt: null,
      errorCode: null,
    });
    expect(r).toBeNull();
    expect((await txn(co.transactionId)).status).toBe("created");
  });
});
