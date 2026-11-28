/**
 * Online payments (gateway) shared definitions (Week 3 / 3E; FR-PGW-001..006, SEC-06/07).
 * A gateway transaction is the CRM's record of ONE order. It is NOT a payment: a CRM payment (and its ledger entry, receipt and
 * optional EMI allocation) exists only after a server-verified CAPTURE has been posted (FR-PGW-003). The browser's own "success" never
 * creates money. No gateway fee is added (OI-14), no price / outstanding balance exists (CD-2), no refund exists (CD-17 / OI-18).
 */
export const GATEWAY_STATUSES = [
  "created",
  "pending",
  "success",
  "failed",
  "needs_review",
] as const;
export type GatewayStatus = (typeof GATEWAY_STATUSES)[number];

/** Visible labels. `needs_review` is a TECHNICAL RECONCILIATION state, not a client-defined financial status. */
export const GATEWAY_STATUS_LABEL: Record<GatewayStatus, string> = {
  created: "Created",
  pending: "Pending",
  success: "Success",
  failed: "Failed",
  needs_review: "Needs review",
};

export const REVIEW_REASONS = [
  "booking_not_eligible",
  "amount_mismatch",
  "currency_mismatch",
  "mode_mismatch",
  "instalment_not_payable",
  "posting_refused",
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

/** Plain-language explanation of why a captured payment could not be recorded. No resolution is offered: that is an open decision. */
export const REVIEW_REASON_LABEL: Record<ReviewReason, string> = {
  booking_not_eligible: "The booking is no longer a confirmed (booked) booking.",
  amount_mismatch: "The amount reported by the gateway differs from the amount of the order.",
  currency_mismatch: "The currency reported by the gateway is not INR.",
  mode_mismatch: "The gateway mode differs from the mode of the order.",
  instalment_not_payable: "The instalment no longer has this much still due.",
  posting_refused: "The payment could not be recorded safely.",
};

export type GatewayTransactionView = {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  instalmentSeq: number | null;
  amount: number;
  currency: "INR";
  mode: "test" | "live";
  status: GatewayStatus;
  reviewReason: ReviewReason | null;
  failureCode: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  verifiedVia: "webhook" | "server_fetch" | null;
  createdAt: string;
  updatedAt: string;
  /** The CRM payment created from this order (success only) and its receipt. */
  paymentId: string | null;
  receiptId: string | null;
  receiptNo: string | null;
};

/** What the browser needs to open the checkout. The key SECRET and the webhook secret are never part of this. */
export type CheckoutInfo = {
  transactionId: string;
  orderId: string;
  amountPaise: number;
  currency: "INR";
  keyId: string;
  /** True when the local FAKE gateway is in use (no real Razorpay call is made). */
  fake: boolean;
  replayed: boolean;
  status: GatewayStatus;
};

export type GatewayConfigView = {
  enabled: boolean;
  mode: string;
  /** The server has an adapter configured (the key values themselves are never shown). */
  configured: boolean;
  adapter: "fake" | "none";
};

/** Razorpay-style paise from a rupee amount, exactly (decimal text arithmetic; no floats). */
export function toPaise(amount: number | string): number {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(amount));
  if (!m) throw new Error("invalid amount");
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
}
