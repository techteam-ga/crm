// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gatewayCallbackSchema } from "@/lib/schemas";
import { FakeGateway, FAKE_KEY_SECRET, FAKE_WEBHOOK_SECRET } from "@/server/gateway/fake";
import { handleWebhookRequest } from "@/server/gateway/http";
import { gatewayLimits, webhookIdentity } from "@/server/gateway/limits";
import { hmacSha256Hex } from "@/server/gateway/signature";
import { readLimitedJson } from "@/server/http/handler";
import {
  declaredLength,
  hasDuplicateTopLevelKeys,
  isJsonContentType,
  readBoundedText,
} from "@/server/security/body-limit";
import type { RateLimiter } from "@/server/security/rate-limit";
import {
  checkTiered,
  DatabaseRateLimiter,
  limiterKeyHash,
  RateLimiterUnavailable,
} from "@/server/security/shared-rate-limit";

/** Week 3E webhook / callback hardening — pure logic and request-level behaviour. No database, no network, no real gateway. */
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const enc = (s: string) => new TextEncoder().encode(s);

/** A request whose body is a stream that records how much of it was actually pulled. */
function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}, log?: string[]) {
  let i = 0;
  const state = { pulls: 0, cancelled: false };
  // highWaterMark 0: nothing is pulled until a consumer actually reads (a default stream pre-fills at construction, which would hide ordering).
  const body = new ReadableStream<Uint8Array>(
    {
      pull(c) {
        state.pulls++;
        log?.push("body:pull");
        if (i < chunks.length) c.enqueue(chunks[i++]);
        else c.close();
      },
      cancel() {
        state.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const req = new Request("http://localhost/api/v1/pg/webhook", {
    method: "POST",
    body,
    headers,
    duplex: "half",
  } as RequestInit);
  return { req, state };
}
const textReq = (text: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/x", { method: "POST", body: text, headers });

describe("body-size cap: enforced while streaming, raw bytes preserved", () => {
  it("accepts a body EXACTLY at the limit and refuses one byte more", async () => {
    const ok = await readBoundedText(textReq("a".repeat(100)), 100);
    expect(ok).toMatchObject({ ok: true, bytes: 100 });
    const big = await readBoundedText(textReq("a".repeat(101)), 100);
    expect(big).toEqual({ ok: false, status: 413, code: "TOO_LARGE" });
  });
  it("a DECLARED length above the cap is refused without reading a single byte", async () => {
    const { req, state } = streamed([enc("x".repeat(50))], { "content-length": "5000" });
    expect(await readBoundedText(req, 100)).toEqual({ ok: false, status: 413, code: "TOO_LARGE" });
    expect(state.pulls).toBeLessThanOrEqual(1);
  });
  it("with NO declared length the stream is cut off as soon as the cap is crossed (the whole body is never buffered)", async () => {
    const chunks = Array.from({ length: 1000 }, () => enc("x".repeat(100)));
    const { req, state } = streamed(chunks);
    expect(await readBoundedText(req, 250)).toEqual({ ok: false, status: 413, code: "TOO_LARGE" });
    expect(state.cancelled).toBe(true);
    expect(state.pulls).toBeLessThan(10); // ~3 chunks, never the 1000
  });
  it("an invalid or lying Content-Length is a 400, not a guess", async () => {
    expect(declaredLength(new Headers({ "content-length": "12abc" }))).toBe("invalid");
    expect(
      await readBoundedText({ headers: new Headers({ "content-length": "-1" }), body: null }, 100),
    ).toMatchObject({ ok: false, status: 400 });
    const { req } = streamed([enc("x".repeat(40))], { "content-length": "10" });
    expect(await readBoundedText(req, 100)).toMatchObject({ ok: false, status: 400 });
  });
  it("preserves the EXACT bytes: multi-byte text, emoji, whitespace and a leading BOM re-encode to the identical bytes, so an HMAC over the string equals an HMAC over the wire", async () => {
    const samples = [
      '{"a":"é₹😀",  "b" :1}\n',
      "﻿" + '{"bom":true}',
      "  \t{}\r\n",
      '{"nested":{"k":"\\u00e9"}}',
    ];
    for (const s of samples) {
      const bytes = enc(s);
      const r = await readBoundedText(streamed([bytes.slice(0, 3), bytes.slice(3)]).req, 4096);
      expect(r).toMatchObject({ ok: true, bytes: bytes.length });
      if (r.ok) {
        expect(Buffer.from(r.text, "utf8").equals(Buffer.from(bytes))).toBe(true);
        expect(hmacSha256Hex("secret", r.text)).toBe(hmacSha256Hex("secret", Buffer.from(bytes)));
      }
    }
  });
  it("a body that is not valid UTF-8 is refused (never silently altered)", async () => {
    const bad = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]);
    expect(await readBoundedText(streamed([bad]).req, 100)).toMatchObject({
      ok: false,
      status: 400,
    });
  });
  it("an empty body is fine at this layer", async () => {
    expect(await readBoundedText({ headers: new Headers(), body: null }, 100)).toEqual({
      ok: true,
      text: "",
      bytes: 0,
    });
  });
  it("content-type: only application/json (with optional parameters)", () => {
    for (const ok of [
      "application/json",
      "Application/JSON; charset=utf-8",
      "application/json;charset=UTF-8",
    ])
      expect(isJsonContentType(new Headers({ "content-type": ok })), ok).toBe(true);
    for (const bad of [
      "",
      "text/plain",
      "application/x-www-form-urlencoded",
      "application/jsonp",
      "multipart/form-data; boundary=x",
    ])
      expect(isJsonContentType(new Headers(bad ? { "content-type": bad } : {})), bad).toBe(false);
  });
});

describe("strict JSON for the callback", () => {
  it("detects a repeated TOP-LEVEL key but not nested keys, array items or key-like text inside strings", () => {
    expect(hasDuplicateTopLevelKeys('{"a":1,"a":2}')).toBe(true);
    expect(hasDuplicateTopLevelKeys('{"orderId":"x", "orderId" : "y"}')).toBe(true);
    expect(hasDuplicateTopLevelKeys('{"a":{"x":1},"b":{"x":2}}')).toBe(false);
    expect(hasDuplicateTopLevelKeys('{"a":"\\"a\\":1","b":[{"a":1},{"a":2}]}')).toBe(false);
    expect(hasDuplicateTopLevelKeys('{"a":1,"b":2}')).toBe(false);
    expect(hasDuplicateTopLevelKeys("not json at all")).toBe(false); // scanning never throws; JSON.parse reports malformed
  });
  const o = { maxBytes: 4096, strictJson: true };
  const post = (body: string, ct = "application/json") =>
    new Request("http://x/", { method: "POST", body, headers: { "content-type": ct } });
  it("rejects a non-JSON content type (415), an oversized body (413), malformed JSON (400) and a repeated key (400)", async () => {
    await expect(readLimitedJson(post("{}", "text/plain"), o)).rejects.toMatchObject({
      status: 415,
    });
    await expect(
      readLimitedJson(post(JSON.stringify({ a: "x".repeat(5000) })), o),
    ).rejects.toMatchObject({ status: 413 });
    await expect(readLimitedJson(post("{not json"), o)).rejects.toMatchObject({ status: 400 });
    await expect(readLimitedJson(post('{"orderId":"a","orderId":"b"}'), o)).rejects.toMatchObject({
      status: 400,
    });
  });
  it("accepts a normal body; the schema is STRICT (an unknown field is refused, not silently dropped)", async () => {
    const v = await readLimitedJson(
      post(JSON.stringify({ orderId: "order_1", paymentId: "pay_1", signature: "a".repeat(64) })),
      o,
    );
    expect(gatewayCallbackSchema.safeParse(v).success).toBe(true);
    expect(gatewayCallbackSchema.safeParse({ ...(v as object), extra: "x" }).success).toBe(false);
    expect(
      gatewayCallbackSchema.safeParse({ ...(v as object), orderId: "o".repeat(65) }).success,
    ).toBe(false);
    expect(
      gatewayCallbackSchema.safeParse({
        orderId: "order 1!",
        paymentId: "p",
        signature: "a".repeat(64),
      }).success,
    ).toBe(false);
  });
});

describe("operational limits and the limiter identity", () => {
  it("defaults, and a sane override", () => {
    expect(gatewayLimits({})).toEqual({
      webhookMaxBytes: 262144,
      webhookPerIdentity: 300,
      webhookGlobal: 1200,
      callbackPerUser: 30,
      callbackGlobal: 300,
      windowSeconds: 60,
      callbackMaxBytes: 4096,
      trustedProxyHops: 1,
    });
    expect(
      gatewayLimits({
        GATEWAY_WEBHOOK_MAX_BYTES: "65536",
        GATEWAY_WEBHOOK_RATE_LIMIT: "50",
        GATEWAY_TRUSTED_PROXY_HOPS: "2",
      }),
    ).toMatchObject({ webhookMaxBytes: 65536, webhookPerIdentity: 50, trustedProxyHops: 2 });
  });
  it("a blank, non-numeric, fractional, zero, negative or out-of-range value falls back to the default (never to 'unlimited')", () => {
    const d = gatewayLimits({});
    for (const v of ["", "  ", "abc", "1.5", "0", "-5", "1e9", "99999999999", "NaN"]) {
      const l = gatewayLimits({
        GATEWAY_WEBHOOK_RATE_LIMIT: v,
        GATEWAY_WEBHOOK_MAX_BYTES: v,
        GATEWAY_RATE_LIMIT_WINDOW_SECONDS: v,
      });
      expect(l.webhookPerIdentity, v).toBe(d.webhookPerIdentity);
      expect(l.webhookMaxBytes, v).toBe(d.webhookMaxBytes);
      expect(l.windowSeconds, v).toBe(d.windowSeconds);
    }
  });
  it("identity: the client address is read from the RIGHT of X-Forwarded-For, so claims prepended by a client are ignored", () => {
    const h = (v?: string) => new Headers(v ? { "x-forwarded-for": v } : {});
    expect(webhookIdentity(h("203.0.113.7"), 1)).toBe("203.0.113.7");
    expect(webhookIdentity(h("6.6.6.6, 1.1.1.1, 203.0.113.7"), 1)).toBe("203.0.113.7");
    expect(webhookIdentity(h("6.6.6.6, 203.0.113.7, 10.0.0.1"), 2)).toBe("203.0.113.7");
    expect(webhookIdentity(h("2001:db8::1"), 1)).toBe("2001:db8::1");
  });
  it("no trusted proxy, a missing header, junk or too few entries all collapse to ONE shared identity (the global limit still bounds everything)", () => {
    const h = (v?: string) => new Headers(v ? { "x-forwarded-for": v } : {});
    expect(webhookIdentity(h("203.0.113.7"), 0)).toBe("unknown");
    expect(webhookIdentity(h(), 1)).toBe("unknown");
    expect(webhookIdentity(h("not-an-ip"), 1)).toBe("unknown");
    expect(webhookIdentity(h("203.0.113.7"), 3)).toBe("unknown");
  });
});

describe("shared limiter client: hashed keys, separate buckets, fail-closed", () => {
  const recorder = (answer: unknown | Error) => {
    const calls: {
      p_bucket: string;
      p_key_hash: string;
      p_limit: number;
      p_window_seconds: number;
    }[] = [];
    const rpc = async (_fn: "rpc_rate_limit_hit", a: (typeof calls)[number]) => {
      calls.push(a);
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { calls, rpc };
  };
  it("sends only a SHA-256 digest: the raw key (an IP address, a user id) never leaves the application", async () => {
    const { calls, rpc } = recorder({ allowed: true, hits: 1, retry_after_seconds: 5 });
    await new DatabaseRateLimiter({ bucket: "pg_webhook", limit: 10, windowSeconds: 60, rpc }).hit(
      "203.0.113.7",
    );
    expect(calls[0].p_key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(calls)).not.toContain("203.0.113.7");
    expect(calls[0].p_key_hash).toBe(limiterKeyHash("pg_webhook", "203.0.113.7"));
  });
  it("the same key in DIFFERENT buckets hashes differently (webhook and callback never share a counter)", () => {
    expect(limiterKeyHash("pg_webhook", "k")).not.toBe(limiterKeyHash("pg_callback", "k"));
    expect(limiterKeyHash("pg_webhook", "a")).not.toBe(limiterKeyHash("pg_webhook", "b"));
  });
  it("maps allowed / denied (with Retry-After) and treats a malformed answer or a thrown error as UNAVAILABLE", async () => {
    const mk = (a: unknown | Error) =>
      new DatabaseRateLimiter({ bucket: "b", limit: 1, windowSeconds: 60, rpc: recorder(a).rpc });
    expect(await mk({ allowed: true }).hit("k")).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(await mk({ allowed: false, retry_after_seconds: 17 }).hit("k")).toEqual({
      allowed: false,
      retryAfterSeconds: 17,
    });
    expect(await mk({ allowed: false }).hit("k")).toEqual({ allowed: false, retryAfterSeconds: 1 });
    for (const bad of [null, {}, { allowed: "yes" }, "x", new Error("db down")])
      await expect(mk(bad as never).hit("k")).rejects.toBeInstanceOf(RateLimiterUnavailable);
  });
  it("tiered: the GLOBAL bucket is checked first and a global refusal never touches the per-identity bucket", async () => {
    const order: string[] = [];
    const lim = (name: string, allowed: boolean): RateLimiter => ({
      hit: async (k) => (
        order.push(name + ":" + k),
        { allowed, retryAfterSeconds: allowed ? 0 : 9 }
      ),
    });
    expect(
      await checkTiered({ global: lim("g", false), perIdentity: lim("i", true) }, "ip"),
    ).toEqual({ allowed: false, retryAfterSeconds: 9 });
    expect(order).toEqual(["g:all"]);
    order.length = 0;
    expect(
      await checkTiered({ global: lim("g", true), perIdentity: lim("i", true) }, "ip"),
    ).toMatchObject({ allowed: true });
    expect(order).toEqual(["g:all", "i:ip"]);
  });
});

describe("the webhook pipeline (frozen order; nothing financial before authentication)", () => {
  afterEach(() => vi.restoreAllMocks());
  const gw = new FakeGateway();
  const MAX = 2048;
  /** A correctly signed webhook whose body is exactly `size` bytes (trailing whitespace is valid JSON), or its natural size when omitted. */
  async function signedBody(size?: number) {
    const { orderId } = await gw.createOrder({
      receipt: "rcpt-hardening",
      amountPaise: 10000,
      currency: "INR",
    });
    const ch = gw.attempt(orderId, "pay");
    const w = gw.webhookFor(ch.paymentId);
    const body = size === undefined ? w.body : w.body + " ".repeat(size - enc(w.body).length);
    return { body, signature: gw.signWebhook(body), eventId: w.headers["x-razorpay-event-id"] };
  }
  function harness(
    o: { global?: boolean; identity?: boolean; unavailable?: boolean; adapter?: boolean } = {},
  ) {
    const events: string[] = [];
    const rpc = vi.fn(
      async () => (
        events.push("rpc"),
        {
          outcome: "posted",
          status: "success",
          replayed: false,
          payment_id: "pay",
          receipt_id: null,
        }
      ),
    );
    const mk = (name: string, allowed: boolean): RateLimiter => ({
      hit: async () => {
        events.push("limiter:" + name);
        if (o.unavailable) throw new RateLimiterUnavailable();
        return { allowed, retryAfterSeconds: 42 };
      },
    });
    const deps = {
      adapter: o.adapter === false ? null : gw,
      rpc: rpc as never,
      tiers: {
        global: mk("global", o.global ?? true),
        perIdentity: mk("identity", o.identity ?? true),
      },
      limits: { webhookMaxBytes: MAX, trustedProxyHops: 1 },
    };
    return { events, rpc, deps };
  }
  const send = async (
    h: ReturnType<typeof harness>,
    s: { body: string; signature?: string | null; eventId?: string | null },
    extra: Record<string, string> = {},
    chunk = 64,
  ) => {
    const bytes = enc(s.body);
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += chunk) chunks.push(bytes.slice(i, i + chunk));
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.7",
      ...extra,
    };
    if (s.signature !== null) headers["x-razorpay-signature"] = s.signature ?? "";
    if (s.eventId !== null) headers["x-razorpay-event-id"] = s.eventId ?? "evt_1";
    const { req, state } = streamed(chunks, headers, h.events);
    const res = await handleWebhookRequest(req, h.deps);
    return { res, state, body: await res.json() };
  };

  it("a valid signed webhook BELOW the limit is accepted (200) and reaches the database function exactly once", async () => {
    const h = harness();
    const s = await signedBody();
    const r = await send(h, s);
    expect(r.res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(r.res.headers.get("cache-control")).toBe("no-store");
  });
  it("FROZEN ORDER: shared rate limit (global, then identity) -> body streamed -> database function; the body is not read before the limiter answers", async () => {
    const h = harness();
    await send(h, await signedBody());
    const first = (n: string) => h.events.indexOf(n);
    expect(h.events.slice(0, 2)).toEqual(["limiter:global", "limiter:identity"]);
    expect(first("body:pull")).toBeGreaterThan(first("limiter:identity"));
    expect(first("rpc")).toBeGreaterThan(h.events.lastIndexOf("body:pull"));
  });
  it("a body EXACTLY at the cap is accepted; one byte over is refused 413 with ZERO database access", async () => {
    const atCap = await signedBody(MAX);
    expect(enc(atCap.body).length).toBe(MAX);
    const h1 = harness();
    expect((await send(h1, atCap)).res.status).toBe(200);
    const over = await signedBody(MAX + 1);
    expect(enc(over.body).length).toBe(MAX + 1);
    const h2 = harness();
    const r = await send(h2, over);
    expect(r.res.status).toBe(413);
    expect(r.body.error.code).toBe("TOO_LARGE");
    expect(h2.rpc).not.toHaveBeenCalled();
  });
  it("an oversized DECLARED body is refused before the limiter, the body and the database are touched", async () => {
    const h = harness();
    const r = await send(h, { body: "{}", signature: "00" }, { "content-length": String(MAX + 1) });
    expect(r.res.status).toBe(413);
    expect(h.events).toEqual([]);
  });
  it("a chunked oversized body is cut off mid-stream (never fully read) and nothing reaches the database", async () => {
    const h = harness();
    const r = await send(h, { body: "x".repeat(MAX * 50), signature: "00" }, {}, 512);
    expect(r.res.status).toBe(413);
    expect(r.state.cancelled).toBe(true);
    expect(r.state.pulls).toBeLessThan(15);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("malformed JSON with a VALID signature, a missing signature and an invalid signature are all 400 with zero database access", async () => {
    const good = await signedBody();
    const garbage = "{ this is not json";
    for (const [name, s] of [
      [
        "malformed JSON, valid signature",
        { body: garbage, signature: gw.signWebhook(garbage), eventId: "evt_1" },
      ],
      ["missing signature", { ...good, signature: null }],
      ["invalid signature", { ...good, signature: "0".repeat(64) }],
      ["altered body", { ...good, body: good.body.replace("captured", "capturex") }],
      ["missing event id", { ...good, eventId: null }],
    ] as const) {
      const h = harness();
      const r = await send(h, s);
      expect(r.res.status, name).toBe(400);
      expect(h.rpc, name).not.toHaveBeenCalled();
    }
  });
  it("raw-byte verification: a body with multi-byte characters and odd whitespace verifies against the bytes that were SIGNED", async () => {
    const body =
      '{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_x","order_id":"order_x","amount":10000,"currency":"INR","note":"é₹😀"}}},  "x":1}\n';
    const h = harness();
    const r = await send(h, { body, signature: gw.signWebhook(body), eventId: "evt_raw" });
    expect(r.res.status).toBe(200); // verified over the exact bytes (re-serialising would have changed them and failed)
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
  it("only application/json is accepted (415 otherwise) before any limiter or body work", async () => {
    const h = harness();
    const r = await send(h, await signedBody(), { "content-type": "text/plain" });
    expect(r.res.status).toBe(415);
    expect(h.events).toEqual([]);
  });
  it("rate limit EXCEEDED -> 429 with Retry-After, the body is never read, nothing reaches the database", async () => {
    for (const which of [{ global: false }, { identity: false }]) {
      const h = harness(which);
      const r = await send(h, await signedBody());
      expect(r.res.status).toBe(429);
      expect(r.res.headers.get("retry-after")).toBe("42");
      expect(r.body.error.code).toBe("RATE_LIMITED");
      expect(h.events).not.toContain("body:pull");
      expect(h.rpc).not.toHaveBeenCalled();
    }
  });
  it("limiter UNAVAILABLE -> fail CLOSED: 503 + Retry-After, no body read, NO database function, no financial mutation; a safe log line only", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = harness({ unavailable: true });
    const s = await signedBody();
    const r = await send(h, s);
    expect(r.res.status).toBe(503);
    expect(r.res.headers.get("retry-after")).toBe("30");
    expect(h.events).toEqual(["limiter:global"]);
    expect(h.rpc).not.toHaveBeenCalled();
    const logged = JSON.stringify(err.mock.calls);
    expect(logged).toContain("PG_RATE_LIMITER_UNAVAILABLE");
    expect(logged).not.toContain(s.signature);
    expect(logged).not.toContain(FAKE_WEBHOOK_SECRET);
  });
  it("not configured -> 503 GATEWAY_NOT_CONFIGURED with no limiter, no body and no database access", async () => {
    const h = harness({ adapter: false });
    const r = await send(h, await signedBody());
    expect(r.res.status).toBe(503);
    expect(r.body.error.code).toBe("GATEWAY_NOT_CONFIGURED");
    expect(h.events).toEqual([]);
  });
  it("responses and logs never contain the signature, the body, or any secret", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = harness();
    const s = await signedBody();
    const r = await send(h, { ...s, signature: "1".repeat(64) });
    const everything = JSON.stringify([r.body, warn.mock.calls]);
    for (const secret of [FAKE_WEBHOOK_SECRET, FAKE_KEY_SECRET, "1".repeat(64), s.body])
      expect(everything).not.toContain(secret);
  });
});

describe("static guarantees", () => {
  it("the webhook route is thin: no direct body read, JSON parse or database access; the pipeline is one tested function", () => {
    const route = strip(read("src/app/api/v1/pg/webhook/route.ts"));
    expect(route).toContain("handleWebhookRequest");
    expect(route).not.toMatch(/req\.(text|json|arrayBuffer|formData)\(/);
    expect(route).not.toMatch(/createSupabase/);
  });
  it("the webhook pipeline calls the limiter before the bounded read and the bounded read before the signature function", () => {
    const http = strip(read("src/server/gateway/http.ts"));
    const lim = http.search(/checkTiered\(\s*deps\.tiers/);
    const rd = http.search(/readBoundedText\(\s*req/);
    const proc = http.indexOf("processWebhook(");
    expect(lim).toBeGreaterThan(0);
    expect(lim).toBeLessThan(rd);
    expect(rd).toBeLessThan(proc);
    expect(http.indexOf("isJsonContentType")).toBeLessThan(lim);
    expect(http.indexOf("declaredLength")).toBeLessThan(lim);
  });
  it("the callback route: bounded strict JSON, permission before limiter, adapter check before limiter, limiter before signature verification, user-id key (no PII)", () => {
    const cb = strip(read("src/app/api/v1/pg/callback/route.ts"));
    expect(cb).toMatch(
      /bodyLimit: \{ maxBytes: gatewayLimits\(\)\.callbackMaxBytes, strictJson: true \}/,
    );
    expect(cb.indexOf('can(session.access, "accounts", "add")')).toBeLessThan(
      cb.indexOf("checkTiered("),
    );
    expect(cb.indexOf("getGatewayAdapter()")).toBeLessThan(cb.indexOf("checkTiered("));
    expect(cb.indexOf("checkTiered(")).toBeLessThan(cb.indexOf("handleCheckoutCallback("));
    expect(cb).toContain("session.authUserId");
    expect(cb).not.toMatch(/session\.(email|userId|name)|x-forwarded|clientMeta/);
    expect(cb).toContain("RateLimiterUnavailable");
  });
  it("the shared limiter code makes no network call, uses no external vendor, and stores nothing but the hash", () => {
    for (const f of [
      "src/server/security/shared-rate-limit.ts",
      "src/server/security/body-limit.ts",
      "src/server/gateway/limits.ts",
    ]) {
      const s = strip(read(f));
      expect(s, f).not.toMatch(/\bfetch\(|redis|upstash|memcache|axios/i);
    }
    const lim = strip(read("src/server/security/shared-rate-limit.ts"));
    expect(lim).toContain("p_key_hash: limiterKeyHash");
  });
  it("the login limiter is untouched (still the documented in-process development limiter)", () => {
    expect(read("src/server/security/rate-limit.ts")).toContain("InMemoryRateLimiter");
    expect(read("src/app/api/v1/auth/login/route.ts")).toContain("getLoginRateLimiter");
  });
  it(".env.example documents the new names without values", () => {
    const env = read(".env.example");
    for (const n of [
      "GATEWAY_WEBHOOK_MAX_BYTES",
      "GATEWAY_WEBHOOK_RATE_LIMIT",
      "GATEWAY_WEBHOOK_GLOBAL_RATE_LIMIT",
      "GATEWAY_CALLBACK_RATE_LIMIT",
      "GATEWAY_CALLBACK_GLOBAL_RATE_LIMIT",
      "GATEWAY_RATE_LIMIT_WINDOW_SECONDS",
      "GATEWAY_TRUSTED_PROXY_HOPS",
    ])
      expect(env).toMatch(new RegExp(`^${n}=\\s*$`, "m"));
  });
  it("the migration touches only its own technical table and function: no payment, ledger, settings or permission statement", () => {
    const mig = strip(
      read("supabase/migrations/20270117100000_gateway_rate_limits.sql").replace(/--.*$/gm, ""),
    );
    expect(mig).not.toMatch(
      /insert into public\.(payments|ledger_entries|receipts|settings|role_permissions|permission_modules|pg_)/i,
    );
    expect(mig.match(/create function/g)?.length).toBe(1);
    expect(mig.match(/create table/g)?.length).toBe(1);
  });
});
