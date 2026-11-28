import "server-only";

/**
 * The gateway PORT. 3E-A..D only ever run against the FAKE implementation (no network). The real Razorpay adapter (3E-E) will implement
 * the same interface; nothing above this file knows which one is in use. Secrets stay inside the adapter and never cross this boundary.
 */
export type GatewayPaymentStatus = "created" | "authorized" | "captured" | "failed";

/** A payment as the GATEWAY reports it (server-to-server). Amounts are integer paise; the CRM compares them with its own order. */
export type GatewayPayment = {
  paymentId: string;
  orderId: string;
  status: GatewayPaymentStatus;
  amountPaise: number;
  currency: string;
  /** ISO timestamp of the capture, when captured. */
  capturedAt: string | null;
  errorCode: string | null;
};

export interface GatewayAdapter {
  readonly name: "fake" | "razorpay";
  readonly isFake: boolean;
  /** The PUBLIC key id the browser checkout needs. Never a secret. */
  readonly keyId: string;
  createOrder(input: {
    receipt: string;
    amountPaise: number;
    currency: "INR";
  }): Promise<{ orderId: string }>;
  /** HMAC of "orderId|paymentId" with the key secret. Proof of an ATTEMPT only; never proof of capture. */
  verifyCheckoutSignature(input: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean;
  /** HMAC of the RAW webhook body with the webhook secret, constant-time. */
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
  /** Server-to-server fetch: what the gateway says about a payment right now (null = unknown). */
  fetchPayment(paymentId: string): Promise<GatewayPayment | null>;
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
}
