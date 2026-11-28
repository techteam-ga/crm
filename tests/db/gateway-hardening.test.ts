// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGateway, FAKE_KEY_SECRET, FAKE_WEBHOOK_SECRET } from "@/server/gateway/fake";
import { handleWebhookRequest } from "@/server/gateway/http";
import {
  createGatewayOrder,
  handleCheckoutCallback,
  type GatewayRpc,
  type GatewayRpcName,
} from "@/server/services/gateway";
import {
  checkTiered,
  DatabaseRateLimiter,
  type LimiterRpc,
} from "@/server/security/shared-rate-limit";
import { asUser, createUser, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3E webhook / callback hardening against a REAL local database (PGlite + test shim): the shared limiter function, its privileges, and the full
 * webhook pipeline with the REAL limiter, the REAL posting functions and the FAKE gateway. No Razorpay, no network, no credential.
 * Single connection: the "concurrent" cases below are serialised by the engine. They prove the atomic upsert (no lost update, exact counts) and the
 * unique key, NOT overlapping transactions; genuinely overlapping requests can only be proven on the hosted database.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let gw: FakeGateway;
let cust: string;
let booking: string;
let mType: string;
let mMode: string;
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const all = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows as Record<string, unknown>[];
const count = async (t: string) => Number((await one(`select count(*)::int n from ${t}`)).n);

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
/** The real shared limiter RPC, executed as the service role (the only role allowed), each hit in its own committed transaction. */
const limiterRpc =
  (now?: () => string): LimiterRpc =>
  (_fn, a) =>
    withRole(
      db,
      "service_role",
      null,
      async (q) =>
        (
          await q("select public.rpc_rate_limit_hit($1,$2,$3,$4,$5) r", [
            a.p_bucket,
            a.p_key_hash,
            a.p_limit,
            a.p_window_seconds,
            now ? now() : null,
          ])
        ).rows[0].r,
      { commit: true },
    );
const hit = (bucket: string, key: string, limit: number, windowSeconds: number, now?: string) =>
  withRole(
    db,
    "service_role",
    null,
    async (q) =>
      (
        await q("select public.rpc_rate_limit_hit($1,$2,$3,$4,$5) r", [
          bucket,
          key,
          limit,
          windowSeconds,
          now ?? null,
        ])
      ).rows[0].r as { allowed: boolean; hits: number; retry_after_seconds: number },
    { commit: true },
  );
const H = (n: number) => n.toString(16).padStart(64, "0"); // a syntactically valid key hash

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

const snap = async () => ({
  payments: await count("payments"),
  ledger: await count("ledger_entries"),
  receipts: await count("receipts"),
  allocations: await count("emi_allocations"),
  counter: Number(
    (await one("select last_seq::int n from receipt_counters where series = 'default'")).n,
  ),
  events: await count("pg_webhook_events"),
  tx: await one(
    "select md5(coalesce(string_agg(t::text, ',' order by id), '')) h from pg_transactions t",
  ),
  audit: await count("audit_logs"),
});
const order = (amount = 100) =>
  createGatewayOrder(
    { db: userDb(ids["Accounts"]), adapter: gw, rpc: svc },
    {
      bookingId: booking,
      customerId: cust,
      amount,
      paymentTypeId: mType,
      paymentModeId: mMode,
      instalmentId: null,
      idempotencyKey: randomUUID(),
    },
  );

beforeEach(async () => {
  db = await freshDb();
  gw = new FakeGateway();
  for (const r of ROLE_NAMES)
    ids[r] = await createUser(db, { userId: r.toLowerCase().replace(/\s+/g, ".") + ".t", role: r });
  const proj = (
    await db.query<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")
  ).rows[0].id;
  const plot = (
    await db.query<{ id: string }>(
      "insert into plots (project_id, plot_no) values ($1,'P1') returning id",
      [proj],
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
  booking = await sa((q) =>
    q("select public.rpc_reserve_plot($1,$2) id", [plot, cust]).then((r) => r.rows[0].id as string),
  );
  await sa((q) => q("select public.rpc_confirm_booking($1, 2500, 0, 'full')", [booking]));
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
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db.close();
});

describe("the shared limiter function: atomic fixed-window counter", () => {
  it("allows up to the limit, then refuses with a positive Retry-After; hits are exact", async () => {
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await hit("pg_webhook", H(1), 3, 60));
    expect(r.map((x) => x.allowed)).toEqual([true, true, true, false]);
    expect(r.map((x) => x.hits)).toEqual([1, 2, 3, 4]);
    expect(r[3].retry_after_seconds).toBeGreaterThanOrEqual(1);
    expect(r[3].retry_after_seconds).toBeLessThanOrEqual(60);
    expect(await count("rate_limit_buckets")).toBe(1);
  });
  it("concurrent increments are never lost (serialised by the engine here; true overlap is a hosted check): 40 simultaneous hits count exactly 40", async () => {
    const res = await Promise.all(
      Array.from({ length: 40 }, () => hit("pg_webhook", H(2), 25, 60)),
    );
    expect(res.map((x) => x.hits).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 40 }, (_, i) => i + 1),
    );
    expect(res.filter((x) => x.allowed)).toHaveLength(25);
    expect((await one("select hits from rate_limit_buckets")).hits).toBe(40);
    expect(await count("rate_limit_buckets")).toBe(1);
  });
  it("buckets and keys are independent counters", async () => {
    await hit("pg_webhook", H(3), 1, 60);
    expect((await hit("pg_webhook", H(3), 1, 60)).allowed).toBe(false);
    expect((await hit("pg_callback", H(3), 1, 60)).allowed).toBe(true); // same key, other bucket
    expect((await hit("pg_webhook", H(4), 1, 60)).allowed).toBe(true); // other key, same bucket
  });
  it("TTL: a new window starts a fresh count, and the expired window's row is removed", async () => {
    const t0 = "2030-01-01T00:00:10Z";
    for (let i = 0; i < 3; i++) await hit("pg_webhook", H(5), 2, 60, t0);
    expect((await hit("pg_webhook", H(5), 2, 60, t0)).allowed).toBe(false);
    expect((await hit("pg_webhook", H(5), 2, 60, "2030-01-01T00:00:50Z")).allowed).toBe(false); // still the same minute
    const next = await hit("pg_webhook", H(5), 2, 60, "2030-01-01T00:01:05Z");
    expect(next).toMatchObject({ allowed: true, hits: 1 });
    expect(await count("rate_limit_buckets")).toBe(1); // the old window's row was cleaned up by this call
    expect(await count("rate_limit_buckets where expires_at < '2030-01-01T00:01:00Z'")).toBe(0);
  });
  it("cleanup is BOUNDED (at most 25 expired rows per call) and drains with traffic", async () => {
    await db.query(
      "insert into rate_limit_buckets (bucket, key_hash, window_start, hits, expires_at) select 'pg_webhook', lpad(to_hex(g), 64, '0'), '2020-01-01'::timestamptz, 1, '2020-01-01 00:01:00+00'::timestamptz from generate_series(1, 100) g",
    );
    expect(await count("rate_limit_buckets")).toBe(100);
    await hit("pg_webhook", H(900), 5, 60);
    expect(await count("rate_limit_buckets where expires_at < now()")).toBe(75); // exactly 25 removed by one call
    for (let i = 0; i < 3; i++) await hit("pg_webhook", H(901 + i), 5, 60);
    expect(await count("rate_limit_buckets where expires_at < now()")).toBe(0);
  });
  it("the table does NOT grow without bound across many windows: with steady traffic it stays at a handful of rows", async () => {
    let max = 0;
    for (let w = 0; w < 120; w++) {
      const t = new Date(Date.UTC(2031, 0, 1, 0, 0, 0) + w * 61_000).toISOString();
      await hit("pg_webhook", H(w % 3), 10, 60, t);
      max = Math.max(max, await count("rate_limit_buckets"));
    }
    expect(max).toBeLessThanOrEqual(4);
  });
  it("refuses a bad bucket, a key that is not a SHA-256 digest (so no raw IP / secret / payload can be stored), a bad limit and a bad window", async () => {
    for (const [b, k, l, w, m] of [
      ["Bad Bucket", H(1), 5, 60, /bad rate-limit bucket/],
      ["x", "203.0.113.7", 5, 60, /SHA-256 hex digest/],
      ["x", "G".repeat(64), 5, 60, /SHA-256 hex digest/],
      ["x", H(1).toUpperCase().replace(/0/g, "A"), 5, 60, /SHA-256 hex digest/],
      ["x", H(1), 0, 60, /bad rate limit/],
      ["x", H(1), 1000001, 60, /bad rate limit/],
      ["x", H(1), 5, 0, /bad rate-limit window/],
      ["x", H(1), 5, 86401, /bad rate-limit window/],
    ] as const)
      await expect(hit(b, k, l, w)).rejects.toThrow(m);
    expect(await count("rate_limit_buckets")).toBe(0);
  });
  it("the table holds ONLY technical columns: no payload, signature, secret, address or customer data", async () => {
    const cols = (
      await all(
        "select column_name c from information_schema.columns where table_name = 'rate_limit_buckets' order by ordinal_position",
      )
    ).map((r) => r.c);
    expect(cols).toEqual(["bucket", "key_hash", "window_start", "hits", "expires_at"]);
    await expect(
      db.query(
        "insert into rate_limit_buckets (bucket, key_hash, window_start, hits, expires_at) values ('x', '203.0.113.7', now(), 1, now())",
      ),
    ).rejects.toThrow(/check/i);
  });
});

describe("shared across application instances", () => {
  it("two separate limiter instances (two 'servers') see ONE counter for the same bucket and key", async () => {
    const mk = () =>
      new DatabaseRateLimiter({
        bucket: "pg_webhook",
        limit: 3,
        windowSeconds: 60,
        rpc: limiterRpc(),
      });
    const a = mk();
    const b = mk();
    expect((await a.hit("203.0.113.7")).allowed).toBe(true);
    expect((await b.hit("203.0.113.7")).allowed).toBe(true);
    expect((await a.hit("203.0.113.7")).allowed).toBe(true);
    expect((await b.hit("203.0.113.7")).allowed).toBe(false); // the fourth hit overall, from the other instance
    expect(await count("rate_limit_buckets")).toBe(1);
  });
  it("webhook and callback use SEPARATE buckets: exhausting one never affects the other", async () => {
    const wh = new DatabaseRateLimiter({
      bucket: "pg_webhook",
      limit: 1,
      windowSeconds: 60,
      rpc: limiterRpc(),
    });
    const cb = new DatabaseRateLimiter({
      bucket: "pg_callback",
      limit: 1,
      windowSeconds: 60,
      rpc: limiterRpc(),
    });
    await wh.hit("same-identity");
    expect((await wh.hit("same-identity")).allowed).toBe(false);
    expect((await cb.hit("same-identity")).allowed).toBe(true);
    expect((await one("select count(distinct bucket)::int n from rate_limit_buckets")).n).toBe(2);
  });
  it("callback policy: normal use passes, the excess is refused; the global bucket caps rotating identities", async () => {
    const tiers = (perUser: number, global: number) => ({
      global: new DatabaseRateLimiter({
        bucket: "pg_callback_global",
        limit: global,
        windowSeconds: 60,
        rpc: limiterRpc(),
      }),
      perIdentity: new DatabaseRateLimiter({
        bucket: "pg_callback",
        limit: perUser,
        windowSeconds: 60,
        rpc: limiterRpc(),
      }),
    });
    const t = tiers(30, 300);
    const results = [];
    for (let i = 0; i < 31; i++) results.push((await checkTiered(t, "user-1")).allowed);
    expect(results.slice(0, 30).every(Boolean)).toBe(true);
    expect(results[30]).toBe(false);
    // rotating identities: the GLOBAL cap (5) stops creating new per-identity rows (fresh counters for this scenario)
    await db.query("delete from rate_limit_buckets");
    const g = tiers(30, 5);
    const rot = [];
    for (let i = 0; i < 12; i++) rot.push((await checkTiered(g, "spoof-" + i)).allowed);
    expect(rot.filter(Boolean)).toHaveLength(5);
    expect(
      await count("rate_limit_buckets where bucket = 'pg_callback' and key_hash <> ''"),
    ).toBeLessThanOrEqual(31 + 0 + 5);
  });
});

describe("who can touch the limiter (nobody but the service role, and only through the function)", () => {
  it("every end-user role and anonymous: no SELECT / INSERT / UPDATE / DELETE / TRUNCATE on the table and no EXECUTE on the function", async () => {
    await hit("pg_webhook", H(7), 5, 60);
    for (const role of ROLE_NAMES) {
      for (const sql of [
        "select * from rate_limit_buckets",
        "insert into rate_limit_buckets (bucket, key_hash, window_start, hits, expires_at) values ('x', repeat('a', 64), now(), 1, now())",
        "update rate_limit_buckets set hits = 1",
        "delete from rate_limit_buckets",
        "truncate rate_limit_buckets",
        `select public.rpc_rate_limit_hit('x', repeat('a', 64), 5, 60)`,
      ])
        await expect(
          asUser(db, ids[role], (async (q: Q) => q(sql)) as never, { commit: true }),
          `${role}: ${sql.slice(0, 28)}`,
        ).rejects.toThrow(/permission denied/);
    }
    for (const sql of [
      "select * from rate_limit_buckets",
      "update rate_limit_buckets set hits = 1",
      "select public.rpc_rate_limit_hit('x', repeat('a', 64), 5, 60)",
    ])
      await expect(
        withRole(db, "anon", null, (q) => q(sql), { commit: true }),
        `anon: ${sql.slice(0, 28)}`,
      ).rejects.toThrow(/permission denied/);
    expect(await count("rate_limit_buckets")).toBe(1);
  });
  it("the function is SECURITY DEFINER with a pinned search_path, executable only by the service role; RLS is on with no policy", async () => {
    const f = await one(
      "select p.prosecdef sd, (coalesce(p.proconfig::text,'') like '%search_path%') pinned, has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('service_role', p.oid, 'execute') svc from pg_proc p where p.proname = 'rpc_rate_limit_hit'",
    );
    expect(f).toEqual({ sd: true, pinned: true, anon: false, auth: false, svc: true });
    expect(
      await one("select relrowsecurity r from pg_class where relname = 'rate_limit_buckets'"),
    ).toEqual({ r: true });
    expect(await count("pg_policies where tablename = 'rate_limit_buckets'")).toBe(0);
  });
});

describe("the webhook pipeline with the REAL limiter and the REAL posting functions", () => {
  const LIMITS = { webhookMaxBytes: 4096, trustedProxyHops: 1 };
  const tiers = (per = 300, global = 1200, rpc: LimiterRpc = limiterRpc()) => ({
    global: new DatabaseRateLimiter({
      bucket: "pg_webhook_global",
      limit: global,
      windowSeconds: 60,
      rpc,
    }),
    perIdentity: new DatabaseRateLimiter({
      bucket: "pg_webhook",
      limit: per,
      windowSeconds: 60,
      rpc,
    }),
  });
  const send = (
    w: { body: string; headers: Record<string, string> },
    o: {
      tiers?: ReturnType<typeof tiers>;
      extra?: Record<string, string>;
      sig?: string;
      limits?: typeof LIMITS;
    } = {},
  ) =>
    handleWebhookRequest(
      new Request("http://localhost/api/v1/pg/webhook", {
        method: "POST",
        body: w.body,
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.7",
          "x-razorpay-signature": o.sig ?? w.headers["x-razorpay-signature"],
          "x-razorpay-event-id": w.headers["x-razorpay-event-id"],
          ...o.extra,
        },
      }),
      { adapter: gw, rpc: svc, tiers: o.tiers ?? tiers(), limits: o.limits ?? LIMITS },
    );
  const paid = async (o: { amountPaise?: number } = {}) => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay", o);
    return { co, ch, w: gw.webhookFor(ch.paymentId) };
  };

  it("a valid signed webhook below the limit posts exactly ONE payment, ledger entry and receipt", async () => {
    const { w } = await paid();
    const before = await snap();
    const res = await send(w);
    expect(res.status).toBe(200);
    const after = await snap();
    expect([
      after.payments - before.payments,
      after.ledger - before.ledger,
      after.receipts - before.receipts,
      after.counter - before.counter,
    ]).toEqual([1, 1, 1, 1]);
  });
  it("a duplicate of the same valid webhook is idempotent (no second payment, ledger entry, receipt or event row)", async () => {
    const { w } = await paid();
    await send(w);
    const mid = await snap();
    const again = await send(w);
    expect(again.status).toBe(200);
    expect(await snap()).toEqual(mid);
  });
  it("invalid signature -> 400 and ZERO mutation of money, events, transactions or audit (only a technical limiter counter exists)", async () => {
    const { w } = await paid();
    const before = await snap();
    for (const sig of [
      "0".repeat(64),
      "",
      "not-hex!!",
      w.headers["x-razorpay-signature"].slice(0, 32),
    ]) {
      const r = await send(w, { sig: sig || "x" });
      expect(r.status).toBe(400);
    }
    const after = await snap();
    expect(after).toEqual(before);
    expect(await count("rate_limit_buckets")).toBeGreaterThan(0); // the only thing written: counters
  });
  it("an oversized body (declared or streamed) -> 413 with ZERO mutation; a declared-oversize request does not even touch the limiter", async () => {
    const { w } = await paid();
    const before = await snap();
    const big = { body: w.body + " ".repeat(5000), headers: w.headers };
    const declared = await send(big, {
      extra: { "content-length": String(new TextEncoder().encode(big.body).length) },
    });
    expect(declared.status).toBe(413);
    expect(await count("rate_limit_buckets")).toBe(0);
    const streamed = await send(big);
    expect(streamed.status).toBe(413);
    expect(await snap()).toEqual(before);
  });
  it("malformed JSON with a VALID signature -> 400, zero mutation", async () => {
    const garbage = "{ not json";
    const before = await snap();
    const r = await send({
      body: garbage,
      headers: {
        "x-razorpay-signature": gw.signWebhook(garbage),
        "x-razorpay-event-id": "evt_garbage",
      },
    });
    expect(r.status).toBe(400);
    expect(await snap()).toEqual(before);
  });
  it("rate limit: a normal burst passes; the excess is 429 with Retry-After and posts NOTHING; the shared counter, not the request, decided", async () => {
    const t = tiers(3, 100);
    const ws = [];
    for (let i = 0; i < 5; i++) ws.push((await paid()).w);
    const before = await snap();
    const statuses = [];
    for (const w of ws) statuses.push((await send(w, { tiers: t })).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    const after = await snap();
    expect(after.payments - before.payments).toBe(3); // the refused two posted nothing
    const refused = await send(ws[4], { tiers: t });
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect((await refused.json()).error.code).toBe("RATE_LIMITED");
  });
  it("a rejected-for-volume webhook can be retried later (a new window) and then posts: nothing was lost or half-done", async () => {
    const { w } = await paid();
    const t = tiers(
      1,
      100,
      limiterRpc(() => "2030-06-01T00:00:10Z"),
    );
    await send({ ...(await paid()).w }, { tiers: t });
    const before = await snap();
    expect((await send(w, { tiers: t })).status).toBe(429);
    expect(await snap()).toEqual(before);
    const later = tiers(
      1,
      100,
      limiterRpc(() => "2030-06-01T00:02:10Z"),
    );
    expect((await send(w, { tiers: later })).status).toBe(200);
    expect((await snap()).payments - before.payments).toBe(1);
  });
  it("limiter OUTAGE -> 503 + Retry-After, fail CLOSED: no payment, ledger, receipt, counter, event or audit change, and nothing is written to the limiter", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { w } = await paid();
    const before = await snap();
    const down: LimiterRpc = async () => {
      throw new Error("database unavailable");
    };
    const r = await send(w, { tiers: tiers(300, 1200, down) });
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("30");
    expect(await snap()).toEqual(before);
    expect(await count("rate_limit_buckets")).toBe(0);
    expect((await send(w)).status).toBe(200); // when the limiter is back, the very same webhook posts
  });
  it("persistence contains no raw payload, signature, secret or address: limiter rows are hashes only and events keep only a SHA-256", async () => {
    const { w } = await paid();
    await send(w);
    const dump = JSON.stringify([
      await all("select * from rate_limit_buckets"),
      await all("select * from pg_webhook_events"),
      await all("select * from pg_transactions"),
    ]);
    for (const s of [
      w.body,
      w.headers["x-razorpay-signature"],
      FAKE_WEBHOOK_SECRET,
      FAKE_KEY_SECRET,
      "203.0.113.7",
    ])
      expect(dump).not.toContain(s);
    for (const r of await all("select key_hash from rate_limit_buckets"))
      expect(r.key_hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("existing behaviour is preserved: a captured payment whose amount differs is needs_review with NO financial row; and an order created while enabled is still processed after the gateway is disabled", async () => {
    const mismatch = await paid({ amountPaise: 12345 });
    const before = await snap();
    expect((await send(mismatch.w)).status).toBe(200);
    expect(
      await one("select status, review_reason from pg_transactions where id = $1", [
        mismatch.co.transactionId,
      ]),
    ).toMatchObject({ status: "needs_review", review_reason: "amount_mismatch" });
    const after = await snap();
    expect([
      after.payments - before.payments,
      after.ledger - before.ledger,
      after.receipts - before.receipts,
      after.counter - before.counter,
    ]).toEqual([0, 0, 0, 0]);
    const ok = await paid();
    await db.query(
      "update settings set value = 'false'::jsonb where key = 'payments.gateway_enabled'",
    );
    const mid = await snap();
    expect((await send(ok.w)).status).toBe(200);
    expect((await snap()).payments - mid.payments).toBe(1);
    await expect(order(10)).rejects.toThrow(); // new orders are still refused while disabled
  });
});

describe("the callback alone can never create money", () => {
  it("a valid checkout signature moves an order toward pending and posts NOTHING when the gateway has not captured the payment", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "authorize");
    const before = await snap();
    const r = await handleCheckoutCallback({ adapter: gw, rpc: svc }, ch);
    expect(r.status).toBe("pending"); // an authorized (not captured) payment: still pending, never success
    const after = await snap();
    expect([
      after.payments - before.payments,
      after.ledger - before.ledger,
      after.receipts - before.receipts,
      after.counter - before.counter,
    ]).toEqual([0, 0, 0, 0]);
    expect(
      (await one("select status from pg_transactions where id = $1", [co.transactionId])).status,
    ).toBe("pending");
  });
  it("an invalid checkout signature changes nothing at all", async () => {
    const co = await order(100);
    const ch = gw.attempt(co.orderId, "pay");
    const before = await snap();
    await expect(
      handleCheckoutCallback({ adapter: gw, rpc: svc }, { ...ch, signature: "0".repeat(64) }),
    ).rejects.toMatchObject({ status: 422 });
    expect(await snap()).toEqual(before);
  });
});
