/**
 * Rate limiting for PUBLIC authentication endpoints (W1-14 — production infrastructure item).
 *
 * `RateLimiter` is the abstraction. The ONLY implementation shipped is `InMemoryRateLimiter`, a per-process
 * DEVELOPMENT defence: it is NOT distributed (each server instance / serverless invocation pool keeps its own
 * counters and they reset on restart), so it must not be presented as production rate limiting. A production backing
 * service (e.g. a shared store or the host's edge rate limiter) is a staging/production decision and is intentionally
 * not chosen here.
 */
export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };

export interface RateLimiter {
  hit(key: string): Promise<RateLimitResult>;
}

export class InMemoryRateLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly opts: {
      limit: number;
      windowMs: number;
      maxKeys?: number;
      now?: () => number;
    },
  ) {}

  async hit(key: string): Promise<RateLimitResult> {
    const now = (this.opts.now ?? Date.now)();
    const windowStart = now - this.opts.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > windowStart);
    if (recent.length >= this.opts.limit) {
      this.hits.set(key, recent);
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + this.opts.windowMs - now) / 1000)),
      };
    }
    recent.push(now);
    this.hits.delete(key); // refresh insertion order for pruning
    this.hits.set(key, recent);
    this.prune();
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private prune() {
    const max = this.opts.maxKeys ?? 10_000;
    while (this.hits.size > max) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) break;
      this.hits.delete(oldest);
    }
  }
}

let loginLimiter: RateLimiter | null = null;

/** Login throttle per client address. Values are infrastructure defaults (env-overridable), not business rules. */
export function getLoginRateLimiter(): RateLimiter {
  if (!loginLimiter) {
    const limit = Number(process.env.LOGIN_RATE_LIMIT_MAX ?? 30);
    const windowSeconds = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_SECONDS ?? 60);
    loginLimiter = new InMemoryRateLimiter({
      limit: Number.isFinite(limit) && limit > 0 ? limit : 30,
      windowMs: (Number.isFinite(windowSeconds) && windowSeconds > 0 ? windowSeconds : 60) * 1000,
    });
  }
  return loginLimiter;
}
