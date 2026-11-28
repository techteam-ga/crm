import "server-only";
import { z } from "zod";

/**
 * Normalises a verified webhook body (Razorpay-style envelope) into what the database function needs. Only the few fields below are
 * read; everything else in the payload (contact details, card / UPI data, notes) is ignored and never stored.
 */
const entity = z.object({
  id: z.string().min(1).max(64),
  order_id: z.string().min(1).max(64).nullable().optional(),
  amount: z.number().int().nonnegative(),
  currency: z.string().min(1).max(8),
  status: z.string().max(32).optional(),
  created_at: z.number().int().nonnegative().optional(),
  error_code: z.string().max(64).nullable().optional(),
});
const envelope = z.object({
  event: z.string().regex(/^[A-Za-z0-9_.]{1,64}$/),
  payload: z.object({ payment: z.object({ entity }).optional() }).optional(),
});

export type NormalisedEvent = {
  eventType: string;
  outcome: "captured" | "authorized" | "failed" | "ignored";
  orderId: string | null;
  paymentId: string | null;
  amountPaise: number | null;
  currency: string | null;
  paidAt: string | null;
  failureCode: string | null;
};

const OUTCOME: Record<string, NormalisedEvent["outcome"]> = {
  "payment.captured": "captured",
  "payment.authorized": "authorized",
  "payment.failed": "failed",
};

/** Returns null when the body is not a usable event envelope (the route answers 400 and writes nothing). */
export function normaliseWebhook(rawBody: string): NormalisedEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const env = envelope.safeParse(json);
  if (!env.success) return null;
  const outcome = OUTCOME[env.data.event] ?? "ignored";
  const p = env.data.payload?.payment?.entity;
  return {
    eventType: env.data.event,
    outcome,
    orderId: p?.order_id ?? null,
    paymentId: p?.id ?? null,
    amountPaise: p?.amount ?? null,
    currency: p?.currency ?? null,
    paidAt: p?.created_at ? new Date(p.created_at * 1000).toISOString() : null,
    failureCode: p?.error_code ?? null,
  };
}
