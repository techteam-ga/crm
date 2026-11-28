import "server-only";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { declaredLength, isJsonContentType, readBoundedText } from "@/server/security/body-limit";
import type { RateLimiter } from "@/server/security/rate-limit";
import {
  checkTiered,
  DatabaseRateLimiter,
  RateLimiterUnavailable,
  type LimiterRpc,
} from "@/server/security/shared-rate-limit";
import { gatewayLimits, webhookIdentity, type GatewayLimits } from "./limits";
import type { GatewayAdapter } from "./port";
import { processWebhook, type GatewayOutcome, type GatewayRpc } from "@/server/services/gateway";

/**
 * The PUBLIC gateway webhook, request level (Week 3E hardening). FROZEN ORDER OF OPERATIONS — nothing financial happens before the webhook is
 * authenticated, and nothing is read, parsed or stored beyond what each step needs:
 *
 *   1  adapter configured?            no  -> 503 GATEWAY_NOT_CONFIGURED   (no I/O at all)
 *   2  content type is JSON?          no  -> 415
 *   3  DECLARED length                bad -> 400; above the cap -> 413    (free; the body is not read)
 *   4  shared rate limit              global bucket, then per-identity    over -> 429 + Retry-After; limiter down -> 503 (fail CLOSED, retriable)
 *   5  bounded streamed read          above the cap while streaming -> 413; not strict UTF-8 -> 400 (the exact raw bytes are preserved)
 *   6  HMAC over the RAW body (constant time)    invalid -> 400, ZERO database access, only a safe log line
 *   7  event id header, parse / normalise (never before 6)
 *   8  database function: dedupe, lock, verify, reconcile, post
 *
 * Why the rate limit sits before the body is read: a request that is going to be refused for volume never costs a buffered body. The size cap still
 * applies before signature work and before any database mutation (step 4 only writes a technical counter: a hashed key, a number and an expiry).
 * Nothing here persists the raw body, the signature or any secret (the database stores only the SHA-256 of the payload).
 */
const noStore = { "Cache-Control": "no-store" };
const err = (status: number, code: string, message: string, extra: Record<string, string> = {}) =>
  Response.json({ error: { code, message } }, { status, headers: { ...noStore, ...extra } });

export type WebhookHttpDeps = {
  adapter: GatewayAdapter | null;
  rpc: GatewayRpc;
  tiers: { global: RateLimiter; perIdentity: RateLimiter };
  limits: Pick<GatewayLimits, "webhookMaxBytes" | "trustedProxyHops">;
  afterPosted?: (o: GatewayOutcome) => Promise<void>;
};

export async function handleWebhookRequest(req: Request, deps: WebhookHttpDeps): Promise<Response> {
  if (!deps.adapter)
    return err(503, "GATEWAY_NOT_CONFIGURED", "Online payments are not configured.");
  if (!isJsonContentType(req.headers))
    return err(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported content type.");
  const declared = declaredLength(req.headers);
  if (declared === "invalid") return err(400, "BAD_REQUEST", "Invalid request.");
  if (declared !== null && declared > deps.limits.webhookMaxBytes) {
    await req.body?.cancel().catch(() => undefined);
    return err(413, "TOO_LARGE", "Request too large.");
  }
  try {
    const gate = await checkTiered(
      deps.tiers,
      webhookIdentity(req.headers, deps.limits.trustedProxyHops),
    );
    if (!gate.allowed)
      return err(429, "RATE_LIMITED", "Too many requests.", {
        "Retry-After": String(gate.retryAfterSeconds),
      });
  } catch (e) {
    if (e instanceof RateLimiterUnavailable) {
      console.error("PG_RATE_LIMITER_UNAVAILABLE"); // fail CLOSED: nothing is processed; the gateway retries later
      return err(503, "TEMPORARILY_UNAVAILABLE", "Please retry later.", { "Retry-After": "30" });
    }
    throw e;
  }
  const body = await readBoundedText(req, deps.limits.webhookMaxBytes);
  if (!body.ok)
    return err(
      body.status,
      body.code,
      body.code === "TOO_LARGE" ? "Request too large." : "Invalid request.",
    );
  try {
    const r = await processWebhook(
      {
        adapter: deps.adapter,
        rpc: deps.rpc,
        afterPosted: deps.afterPosted,
        maxBytes: deps.limits.webhookMaxBytes,
      },
      body.text,
      {
        signature: req.headers.get("x-razorpay-signature"),
        eventId: req.headers.get("x-razorpay-event-id"),
      },
    );
    return Response.json(r.body, { status: r.status, headers: noStore });
  } catch (e) {
    // a database / infrastructure failure: 500 so the gateway retries (the function is idempotent). Nothing internal is echoed.
    console.error("PG_WEBHOOK_FAILED:", e instanceof Error ? e.message : "unknown");
    return err(500, "INTERNAL", "Something went wrong.");
  }
}

// ---- shared limiter wiring (service role only: the counting function is not executable by any end-user role) ----------------------------------
const limiterRpc: LimiterRpc = async (fn, args) => {
  const { data, error } = await createSupabaseAdminClient().rpc(fn as never, args as never);
  if (error) throw error;
  return data;
};

export function webhookTiers(limits: GatewayLimits = gatewayLimits()) {
  return {
    global: new DatabaseRateLimiter({
      bucket: "pg_webhook_global",
      limit: limits.webhookGlobal,
      windowSeconds: limits.windowSeconds,
      rpc: limiterRpc,
    }),
    perIdentity: new DatabaseRateLimiter({
      bucket: "pg_webhook",
      limit: limits.webhookPerIdentity,
      windowSeconds: limits.windowSeconds,
      rpc: limiterRpc,
    }),
  };
}
export function callbackTiers(limits: GatewayLimits = gatewayLimits()) {
  return {
    global: new DatabaseRateLimiter({
      bucket: "pg_callback_global",
      limit: limits.callbackGlobal,
      windowSeconds: limits.windowSeconds,
      rpc: limiterRpc,
    }),
    perIdentity: new DatabaseRateLimiter({
      bucket: "pg_callback",
      limit: limits.callbackPerUser,
      windowSeconds: limits.windowSeconds,
      rpc: limiterRpc,
    }),
  };
}
