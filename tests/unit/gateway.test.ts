// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GATEWAY_STATUSES,
  GATEWAY_STATUS_LABEL,
  REVIEW_REASONS,
  REVIEW_REASON_LABEL,
  toPaise,
} from "@/lib/gateway";
import {
  gatewayCallbackSchema,
  gatewayFakeDriveSchema,
  gatewayListQuerySchema,
  gatewayOrderCreateSchema,
} from "@/lib/schemas";
import {
  FakeGateway,
  FAKE_KEY_SECRET,
  FAKE_WEBHOOK_SECRET,
  fakeWebhookBody,
} from "@/server/gateway/fake";
import { normaliseWebhook } from "@/server/gateway/events";
import { getGatewayAdapter } from "@/server/gateway";
import { hmacSha256Hex, safeEqualHex, sha256Hex } from "@/server/gateway/signature";

/** Week 3 / 3E — pure logic: money, schemas, signatures, event parsing, adapter selection, and static secret hygiene. No database, no network. */
const root = path.resolve(import.meta.dirname, "../..");
const U = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";

describe("paise (exact decimal text arithmetic, no floats)", () => {
  it.each([
    ["1", 100],
    ["1250.5", 125050],
    ["300.25", 30025],
    ["0.01", 1],
    ["999999999999.99", 99999999999999],
    [100, 10000],
    [0.1, 10],
  ])("%s -> %s paise", (a, p) => expect(toPaise(a)).toBe(p));
  it.each(["", "abc", "1.234", "-1", "1e3", "1,000", "9999999999999"])("rejects %j", (a) =>
    expect(() => toPaise(a)).toThrow(),
  );
  it("never drifts for values where floating point would", () => {
    expect(toPaise("1.15")).toBe(115);
    expect(toPaise("0.07")).toBe(7);
    expect(toPaise("19.99")).toBe(1999);
  });
});

describe("state vocabulary", () => {
  it("is exactly created / pending / success / failed / needs_review, each with a label", () => {
    expect([...GATEWAY_STATUSES]).toEqual([
      "created",
      "pending",
      "success",
      "failed",
      "needs_review",
    ]);
    for (const s of GATEWAY_STATUSES) expect(GATEWAY_STATUS_LABEL[s]).toBeTruthy();
  });
  it("every review reason has a plain-language label and none offers a resolution", () => {
    for (const r of REVIEW_REASONS) {
      expect(REVIEW_REASON_LABEL[r]).toBeTruthy();
      expect(REVIEW_REASON_LABEL[r]).not.toMatch(/refund|resolve|approve|apply/i);
    }
  });
});

describe("request schemas", () => {
  const base = {
    bookingId: U,
    customerId: U,
    amount: 1250.5,
    paymentTypeId: U,
    paymentModeId: U,
    idempotencyKey: U,
  };
  it("accepts a valid order and an optional explicit instalment", () => {
    expect(gatewayOrderCreateSchema.safeParse(base).success).toBe(true);
    expect(gatewayOrderCreateSchema.safeParse({ ...base, instalmentId: U }).success).toBe(true);
    expect(gatewayOrderCreateSchema.safeParse({ ...base, instalmentId: null }).success).toBe(true);
  });
  it.each([0, -1, 10.123, 1e21, Number.NaN, Infinity])("rejects the amount %s", (amount) =>
    expect(gatewayOrderCreateSchema.safeParse({ ...base, amount }).success).toBe(false),
  );
  it("has no fee, currency, mode or status input: those can never be supplied by a client", () => {
    const shape = Object.keys(gatewayOrderCreateSchema.shape);
    expect(shape.sort()).toEqual([
      "amount",
      "bookingId",
      "customerId",
      "idempotencyKey",
      "instalmentId",
      "paymentModeId",
      "paymentTypeId",
    ]);
    expect(
      gatewayOrderCreateSchema.parse({ ...base, fee: 5, currency: "USD", status: "success" }),
    ).not.toHaveProperty("fee");
  });
  it("the callback accepts only identifiers and a hex signature", () => {
    expect(
      gatewayCallbackSchema.safeParse({
        orderId: "order_1",
        paymentId: "pay_1",
        signature: "ab".repeat(32),
      }).success,
    ).toBe(true);
    for (const bad of [
      { orderId: "order 1", paymentId: "pay_1", signature: "ab".repeat(32) },
      { orderId: "order_1", paymentId: "pay_1", signature: "zz".repeat(32) },
      { orderId: "order_1", paymentId: "pay_1", signature: "ab" },
      { orderId: "order_1", paymentId: "../x", signature: "ab".repeat(32) },
    ])
      expect(gatewayCallbackSchema.safeParse(bad).success).toBe(false);
  });
  it("the list query accepts only known statuses and a sane page", () => {
    expect(gatewayListQuerySchema.parse({ status: "needs_review", page: "2" })).toEqual({
      status: "needs_review",
      page: 2,
    });
    expect(gatewayListQuerySchema.safeParse({ status: "refunded" }).success).toBe(false);
    expect(gatewayListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  });
  it("the fake driver only knows pay / authorize / fail", () => {
    expect(gatewayFakeDriveSchema.safeParse({ orderId: "o_1", scenario: "pay" }).success).toBe(
      true,
    );
    expect(gatewayFakeDriveSchema.safeParse({ orderId: "o_1", scenario: "refund" }).success).toBe(
      false,
    );
  });
});

describe("signature primitives", () => {
  it("hmac is deterministic SHA-256 hex and depends on secret and bytes", () => {
    const a = hmacSha256Hex("s", "body");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(hmacSha256Hex("s", "body")).toBe(a);
    expect(hmacSha256Hex("s2", "body")).not.toBe(a);
    expect(hmacSha256Hex("s", "body ")).not.toBe(a);
    expect(sha256Hex("body")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("safeEqualHex: equal, unequal, wrong length, missing, malformed, case-insensitive hex", () => {
    const a = hmacSha256Hex("s", "x");
    expect(safeEqualHex(a, a)).toBe(true);
    expect(safeEqualHex(a, a.toUpperCase())).toBe(true);
    expect(safeEqualHex(a, hmacSha256Hex("s", "y"))).toBe(false);
    expect(safeEqualHex(a, a.slice(0, 62))).toBe(false);
    expect(safeEqualHex(a, null)).toBe(false);
    expect(safeEqualHex(a, undefined)).toBe(false);
    expect(safeEqualHex(a, "")).toBe(false);
    expect(safeEqualHex(a, "not hex")).toBe(false);
  });
  it("uses a constant-time comparison primitive (no early-exit string compare of signatures)", () => {
    const src = readFileSync(path.join(root, "src/server/gateway/signature.ts"), "utf8");
    expect(src).toContain("timingSafeEqual");
    expect(src).not.toMatch(/===\s*given|given\s*===|expected\s*===/);
  });
});

describe("fake gateway (deterministic, no network)", () => {
  it("round-trips a checkout signature and rejects tampering / another order", async () => {
    const gw = new FakeGateway();
    const o = await gw.createOrder({ receipt: "r1", amountPaise: 500, currency: "INR" });
    const c = gw.attempt(o.orderId, "pay");
    expect(gw.verifyCheckoutSignature(c)).toBe(true);
    expect(gw.verifyCheckoutSignature({ ...c, paymentId: "pay_other" })).toBe(false);
    expect(gw.verifyCheckoutSignature({ ...c, orderId: "order_other" })).toBe(false);
    expect(gw.verifyCheckoutSignature({ ...c, signature: "0".repeat(64) })).toBe(false);
  });
  it("signs webhooks over the exact body with the webhook secret only", async () => {
    const gw = new FakeGateway();
    const o = await gw.createOrder({ receipt: "r1", amountPaise: 500, currency: "INR" });
    const w = gw.webhookFor(gw.attempt(o.orderId, "pay").paymentId);
    const sig = w.headers["x-razorpay-signature"];
    expect(gw.verifyWebhookSignature(w.body, sig)).toBe(true);
    expect(gw.verifyWebhookSignature(w.body + " ", sig)).toBe(false);
    expect(gw.verifyWebhookSignature(w.body, hmacSha256Hex(FAKE_KEY_SECRET, w.body))).toBe(false); // the key secret is not the webhook secret
    expect(gw.verifyWebhookSignature(w.body, null)).toBe(false);
  });
  it("reports payments server-to-server and never invents one", async () => {
    const gw = new FakeGateway();
    const o = await gw.createOrder({ receipt: "r1", amountPaise: 500, currency: "INR" });
    expect(await gw.fetchPayment("pay_unknown")).toBeNull();
    const c = gw.attempt(o.orderId, "authorize");
    expect(await gw.fetchPayment(c.paymentId)).toMatchObject({
      status: "authorized",
      amountPaise: 500,
      currency: "INR",
    });
    expect(await gw.fetchOrderPayments(o.orderId)).toHaveLength(1);
    expect(() => gw.attempt("order_nope", "pay")).toThrow();
  });
  it("test secrets are obviously fake, not production-looking keys", () => {
    for (const s of [FAKE_KEY_SECRET, FAKE_WEBHOOK_SECRET]) {
      expect(s).toMatch(/fake|test/);
      expect(s).not.toMatch(/^rzp_|^whsec_/);
    }
  });
});

describe("webhook event normalisation keeps only what is needed", () => {
  const body = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_1",
            order_id: "order_1",
            amount: 12345,
            currency: "INR",
            status: "captured",
            created_at: 1_700_000_000,
            contact: "+911234567890",
            email: "x@example.invalid",
            card: { last4: "4242" },
            vpa: "a@upi",
            notes: { customer: "Name" },
            ...extra,
          },
        },
      },
    });
  it("extracts ids, paise, currency, time and failure code only — never contact, card, UPI or notes", () => {
    const e = normaliseWebhook(body());
    expect(e).toEqual({
      eventType: "payment.captured",
      outcome: "captured",
      orderId: "order_1",
      paymentId: "pay_1",
      amountPaise: 12345,
      currency: "INR",
      paidAt: "2023-11-14T22:13:20.000Z",
      failureCode: null,
    });
    expect(JSON.stringify(e)).not.toMatch(/4242|upi|example|\+91|Name/);
  });
  it("maps the three payment events and ignores every other event", () => {
    expect(normaliseWebhook(body())!.outcome).toBe("captured");
    expect(
      normaliseWebhook(
        fakeWebhookBody("payment.authorized", { paymentId: "p", orderId: "o", amountPaise: 1 }),
      )!.outcome,
    ).toBe("authorized");
    expect(
      normaliseWebhook(
        fakeWebhookBody("payment.failed", {
          paymentId: "p",
          orderId: "o",
          amountPaise: 1,
          errorCode: "E1",
        }),
      ),
    ).toMatchObject({ outcome: "failed", failureCode: "E1" });
    expect(
      normaliseWebhook(
        fakeWebhookBody("order.paid", { paymentId: "p", orderId: "o", amountPaise: 1 }),
      )!.outcome,
    ).toBe("ignored");
    expect(normaliseWebhook(JSON.stringify({ event: "refund.processed" }))).toMatchObject({
      outcome: "ignored",
      orderId: null,
    });
  });
  it.each([
    "",
    "not json",
    "[]",
    "{}",
    JSON.stringify({ event: "bad event!" }),
    JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: "p", amount: -1, currency: "INR" } } },
    }),
  ])("rejects a malformed body %#", (b) => expect(normaliseWebhook(b)).toBeNull());
});

describe("adapter selection (SEC-07: configuration is the server environment)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("is 'not configured' by default", () => {
    vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", "");
    expect(getGatewayAdapter()).toBeNull();
  });
  it("the fake adapter works outside production only", () => {
    vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", "fake");
    vi.stubEnv("NODE_ENV", "development");
    expect(getGatewayAdapter()?.name).toBe("fake");
    vi.stubEnv("NODE_ENV", "production");
    expect(getGatewayAdapter()).toBeNull();
  });
  it("an unknown adapter name (including 'razorpay', which does not exist until 3E-E) yields no adapter", () => {
    vi.stubEnv("NODE_ENV", "development");
    for (const v of ["razorpay", "live", "FAKE", "1"]) {
      vi.stubEnv("PAYMENT_GATEWAY_ADAPTER", v);
      expect(getGatewayAdapter(), v).toBeNull();
    }
  });
});

describe("static hygiene (nothing secret in source, nothing real in the repo)", () => {
  const walk = (dir: string, out: string[] = []) => {
    for (const f of readdirSync(dir)) {
      const p = path.join(dir, f);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.(ts|tsx|sql|md|example)$/.test(f) || f === ".env.example") out.push(p);
    }
    return out;
  };
  const src = walk(path.join(root, "src")).map((p) => [p, readFileSync(p, "utf8")] as const);
  it("no real-looking Razorpay key or secret literal exists anywhere in src or migrations", () => {
    const files = [
      ...src,
      ...walk(path.join(root, "supabase/migrations")).map(
        (p) => [p, readFileSync(p, "utf8")] as const,
      ),
    ];
    for (const [p, text] of files) {
      expect(text, p).not.toMatch(/rzp_(test|live)_[A-Za-z0-9]{6,}/);
      expect(text, p).not.toMatch(/whsec_[A-Za-z0-9]{6,}/);
    }
  });
  it("the Razorpay key / webhook secret env names are not READ by any code yet (3E-E) and are never public variables", () => {
    for (const [p, text] of src) {
      expect(text, p).not.toMatch(/NEXT_PUBLIC_RAZORPAY|NEXT_PUBLIC_.*(SECRET|WEBHOOK)/);
      expect(text, p).not.toMatch(/process\.env\.RAZORPAY_/);
    }
  });
  it(".env.example documents names only, no values", () => {
    const env = readFileSync(path.join(root, ".env.example"), "utf8");
    for (const line of env.split("\n"))
      if (/RAZORPAY|PAYMENT_GATEWAY/.test(line) && !line.startsWith("#"))
        expect(line).toMatch(/=\s*$/);
    expect(env).toMatch(/# RAZORPAY_KEY_SECRET=\s*$/m);
  });
  it("only the webhook is a public API path, and gateway secrets are used only inside src/server/gateway", () => {
    const proxy = readFileSync(path.join(root, "src/proxy.ts"), "utf8");
    const publics = proxy.match(/const PUBLIC_PATHS = \[([\s\S]*?)\];/)![1];
    expect(publics).toContain("pg\\/webhook");
    expect(publics).not.toMatch(/pg\\\/(orders|callback|transactions|dev)/);
    for (const [p, text] of src)
      if (/FAKE_(KEY|WEBHOOK)_SECRET|FAKE_KEY_ID/.test(text))
        expect(p.replaceAll("\\", "/")).toMatch(/src\/server\/gateway\/|src\/app\/api\/v1\/pg\//);
  });
  it("no client component imports server gateway code, the admin client or the service-role env", () => {
    for (const [p, text] of src) {
      if (!/^\s*["']use client["']/.test(text)) continue;
      expect(text, p).not.toMatch(/@\/server\/|admin-client|SUPABASE_SERVICE_ROLE_KEY/);
    }
  });
  it("the webhook never parses JSON before verifying: the request layer streams RAW bytes and the signature is checked before the database function", () => {
    const route = readFileSync(path.join(root, "src/app/api/v1/pg/webhook/route.ts"), "utf8");
    expect(route).toContain("handleWebhookRequest");
    expect(route).not.toContain("req.json()");
    expect(route).not.toContain("req.text()");
    const http = readFileSync(path.join(root, "src/server/gateway/http.ts"), "utf8");
    expect(http).not.toContain(".json()");
    expect(http).toContain("readBoundedText");
    const svc = readFileSync(path.join(root, "src/server/services/gateway.ts"), "utf8");
    const fn = svc.slice(
      svc.indexOf("export async function processWebhook"),
      svc.indexOf("// ---- reconciliation"),
    );
    expect(fn.indexOf("verifyWebhookSignature")).toBeGreaterThan(-1);
    expect(fn.indexOf("verifyWebhookSignature")).toBeLessThan(fn.indexOf("deps.rpc("));
    expect(fn.indexOf("verifyWebhookSignature")).toBeLessThan(fn.indexOf("normaliseWebhook"));
  });
});
