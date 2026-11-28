import { createHash } from "node:crypto";
import type { RateLimiter, RateLimitResult } from "./rate-limit";

/**
 * Shared (cross-instance) rate limiting backed by PostgreSQL (Week 3E hardening). Implements the existing `RateLimiter` interface, so callers do not
 * change. The atomic counting lives in the database function `rpc_rate_limit_hit` (service role only). This class only hashes the key and maps the answer.
 *
 * Keys: the database never sees a raw key. It receives SHA-256(bucket + NUL + key): no IP address, user id, signature, secret or payload is stored.
 * FAILURE: if the limiter cannot answer (database unavailable, bad response), `hit` THROWS `RateLimiterUnavailable`. Callers must fail CLOSED (refuse
 * the request, do nothing financial); there is deliberately no "allow when unsure" path here.
 */
export class RateLimiterUnavailable extends Error {
  constructor() {
    super("rate limiter unavailable");
    this.name = "RateLimiterUnavailable";
  }
}

export type LimiterRpc = (
  fn: "rpc_rate_limit_hit",
  args: { p_bucket: string; p_key_hash: string; p_limit: number; p_window_seconds: number },
) => Promise<unknown>;

export const limiterKeyHash = (bucket: string, key: string): string => {
  const material = bucket + "\u0000" + key;
  return createHash("sha256").update(material).digest("hex");
};

export class DatabaseRateLimiter implements RateLimiter {
  constructor(
    private readonly o: { bucket: string; limit: number; windowSeconds: number; rpc: LimiterRpc },
  ) {}

  async hit(key: string): Promise<RateLimitResult> {
    let r: unknown;
    try {
      r = await this.o.rpc("rpc_rate_limit_hit", {
        p_bucket: this.o.bucket,
        p_key_hash: limiterKeyHash(this.o.bucket, key),
        p_limit: this.o.limit,
        p_window_seconds: this.o.windowSeconds,
      });
    } catch {
      throw new RateLimiterUnavailable();
    }
    const v = r as { allowed?: unknown; retry_after_seconds?: unknown } | null;
    if (!v || typeof v.allowed !== "boolean") throw new RateLimiterUnavailable();
    return {
      allowed: v.allowed,
      retryAfterSeconds: v.allowed
        ? 0
        : Math.max(
            1,
            Number.isFinite(Number(v.retry_after_seconds)) ? Number(v.retry_after_seconds) : 1,
          ),
    };
  }
}

/**
 * Global bucket first, then the per-identity bucket. Checking the global one first bounds how many distinct per-identity rows can ever be created in a
 * window (an attacker rotating spoofed identities is stopped by the global limit before it can create more). Throws RateLimiterUnavailable.
 */
export async function checkTiered(
  tiers: { global: RateLimiter; perIdentity: RateLimiter },
  identity: string,
): Promise<RateLimitResult> {
  const g = await tiers.global.hit("all");
  if (!g.allowed) return g;
  return tiers.perIdentity.hit(identity);
}
