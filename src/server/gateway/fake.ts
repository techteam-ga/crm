import "server-only";
import { hmacSha256Hex, safeEqualHex } from "./signature";
import type { GatewayAdapter, GatewayPayment, GatewayPaymentStatus } from "./port";

/**
 * FAKE gateway for local development and tests. No network, no real Razorpay. The secrets below are TEST-ONLY constants (they protect
 * nothing and are not real credentials); a real adapter reads real secrets from server environment variables instead.
 * The fake keeps a tiny in-memory ledger of "what the gateway knows" so scenarios are deterministic.
 */
export const FAKE_KEY_ID = "fake_key_id_local";
export const FAKE_KEY_SECRET = "fake-key-secret-for-local-tests-only";
export const FAKE_WEBHOOK_SECRET = "fake-webhook-secret-for-local-tests-only";

export type FakeScenario =
  | "pay" // the payer pays: the gateway captures
  | "authorize" // an attempt is in progress, not captured yet
  | "fail"; // the attempt fails

type StoredOrder = { orderId: string; receipt: string; amountPaise: number; currency: string };

/** Webhook envelope in the Razorpay shape (the parts the CRM reads). */
export function fakeWebhookBody(
  event: "payment.captured" | "payment.authorized" | "payment.failed" | "order.paid",
  p: {
    paymentId: string;
    orderId: string;
    amountPaise: number;
    currency?: string;
    errorCode?: string | null;
    createdAtSec?: number;
  },
): string {
  return JSON.stringify({
    event,
    payload: {
      payment: {
        entity: {
          id: p.paymentId,
          order_id: p.orderId,
          amount: p.amountPaise,
          currency: p.currency ?? "INR",
          status:
            event === "payment.captured"
              ? "captured"
              : event === "payment.failed"
                ? "failed"
                : "authorized",
          created_at: p.createdAtSec ?? 1_700_000_000,
          error_code: p.errorCode ?? null,
        },
      },
    },
  });
}

export class FakeGateway implements GatewayAdapter {
  readonly name = "fake" as const;
  readonly isFake = true;
  readonly keyId = FAKE_KEY_ID;
  private orders = new Map<string, StoredOrder>();
  private payments = new Map<string, GatewayPayment>();
  private seq = 0;
  constructor(
    private readonly keySecret = FAKE_KEY_SECRET,
    private readonly webhookSecret = FAKE_WEBHOOK_SECRET,
  ) {}

  async createOrder(i: { receipt: string; amountPaise: number; currency: "INR" }) {
    const orderId = `order_fake_${++this.seq}_${i.receipt.replace(/[^A-Za-z0-9]/g, "").slice(0, 12)}`;
    this.orders.set(orderId, {
      orderId,
      receipt: i.receipt,
      amountPaise: i.amountPaise,
      currency: i.currency,
    });
    return { orderId };
  }

  verifyCheckoutSignature(i: { orderId: string; paymentId: string; signature: string }): boolean {
    return safeEqualHex(hmacSha256Hex(this.keySecret, `${i.orderId}|${i.paymentId}`), i.signature);
  }

  verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
    return safeEqualHex(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }

  async fetchPayment(paymentId: string) {
    return this.payments.get(paymentId) ?? null;
  }

  async fetchOrderPayments(orderId: string) {
    return [...this.payments.values()].filter((p) => p.orderId === orderId);
  }

  // ---- scenario helpers (fake only: they do what a real payer / the real gateway would do) --------------------------------------------
  /** The payer attempts a payment; returns what the browser checkout would hand back. */
  attempt(
    orderId: string,
    scenario: FakeScenario,
    o: { amountPaise?: number; currency?: string; paymentId?: string } = {},
  ) {
    const order = this.orders.get(orderId);
    if (!order) throw new Error("unknown fake order");
    const paymentId = o.paymentId ?? `pay_fake_${++this.seq}`;
    const status: GatewayPaymentStatus =
      scenario === "pay" ? "captured" : scenario === "authorize" ? "authorized" : "failed";
    this.payments.set(paymentId, {
      paymentId,
      orderId,
      status,
      amountPaise: o.amountPaise ?? order.amountPaise,
      currency: o.currency ?? order.currency,
      capturedAt: status === "captured" ? "2026-10-04T05:00:00.000Z" : null,
      errorCode: status === "failed" ? "FAKE_PAYMENT_FAILED" : null,
    });
    return {
      orderId,
      paymentId,
      signature: hmacSha256Hex(this.keySecret, `${orderId}|${paymentId}`),
    };
  }

  /** The gateway's webhook for a payment it knows: raw body + the signature header the CRM must verify. */
  webhookFor(
    paymentId: string,
    o: {
      eventId?: string;
      event?: "payment.captured" | "payment.authorized" | "payment.failed" | "order.paid";
    } = {},
  ) {
    const p = this.payments.get(paymentId);
    if (!p) throw new Error("unknown fake payment");
    const event =
      o.event ??
      (p.status === "captured"
        ? "payment.captured"
        : p.status === "failed"
          ? "payment.failed"
          : "payment.authorized");
    const body = fakeWebhookBody(event, {
      paymentId: p.paymentId,
      orderId: p.orderId,
      amountPaise: p.amountPaise,
      currency: p.currency,
      errorCode: p.errorCode,
    });
    return {
      body,
      headers: {
        "x-razorpay-signature": hmacSha256Hex(this.webhookSecret, body),
        "x-razorpay-event-id": o.eventId ?? `evt_fake_${++this.seq}`,
      },
    };
  }

  /** Signs ANY body with the webhook secret (for tampering / forged-signature cases the test mutates the body or the signature afterwards). */
  signWebhook(body: string) {
    return hmacSha256Hex(this.webhookSecret, body);
  }
}

/** One process-wide instance in development so successive requests see the same fake "gateway" state. */
const g = globalThis as unknown as { __fakeGateway?: FakeGateway };
export const sharedFakeGateway = () => (g.__fakeGateway ??= new FakeGateway());
