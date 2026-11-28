import { isIP } from "node:net";

/**
 * Operational limits for the PUBLIC gateway webhook and the checkout callback (Week 3E hardening). These are OPERATIONAL DEFAULTS chosen to be safe
 * for a low-volume CRM, NOT business rules; each is overridable by an environment variable. An unset, blank, non-integer or out-of-range value falls
 * back to the default (never to "unlimited").
 *
 *   webhook body cap        256 KiB   a real gateway event is a few KiB; far above that is not a gateway event
 *   webhook per identity    300 / 60 s    tolerates provider bursts and retries from a handful of provider addresses
 *   webhook global          1200 / 60 s   hard ceiling across all identities (also bounds limiter rows)
 *   callback per user       30 / 60 s     browser-facing: one call per payment attempt
 *   callback global         300 / 60 s
 *   callback body cap       4 KiB     three short identifiers
 */
export type GatewayLimits = {
  webhookMaxBytes: number;
  webhookPerIdentity: number;
  webhookGlobal: number;
  callbackPerUser: number;
  callbackGlobal: number;
  windowSeconds: number;
  callbackMaxBytes: number;
  trustedProxyHops: number;
};

const intEnv = (
  env: Record<string, string | undefined>,
  name: string,
  def: number,
  min: number,
  max: number,
) => {
  const v = env[name];
  if (v === undefined || v.trim() === "") return def;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

export function gatewayLimits(
  env: Record<string, string | undefined> = process.env,
): GatewayLimits {
  return {
    webhookMaxBytes: intEnv(env, "GATEWAY_WEBHOOK_MAX_BYTES", 256 * 1024, 1024, 1024 * 1024),
    webhookPerIdentity: intEnv(env, "GATEWAY_WEBHOOK_RATE_LIMIT", 300, 1, 100_000),
    webhookGlobal: intEnv(env, "GATEWAY_WEBHOOK_GLOBAL_RATE_LIMIT", 1200, 1, 1_000_000),
    callbackPerUser: intEnv(env, "GATEWAY_CALLBACK_RATE_LIMIT", 30, 1, 100_000),
    callbackGlobal: intEnv(env, "GATEWAY_CALLBACK_GLOBAL_RATE_LIMIT", 300, 1, 1_000_000),
    windowSeconds: intEnv(env, "GATEWAY_RATE_LIMIT_WINDOW_SECONDS", 60, 10, 3600),
    callbackMaxBytes: 4096,
    trustedProxyHops: intEnv(env, "GATEWAY_TRUSTED_PROXY_HOPS", 1, 0, 5),
  };
}

/**
 * The webhook's limiter identity. X-Forwarded-For is client-controllable unless a trusted proxy appends to it, so the address is taken from the RIGHT:
 * with N trusted proxies the client address is the Nth entry from the end (entries to its left are whatever the client claimed and are ignored).
 * 0 trusted hops = the server is exposed directly: no forwarded header is trustworthy, so everyone shares one identity. An absent or invalid address
 * also yields the shared identity "unknown". A wrong hop count can therefore only make the PER-IDENTITY limit coarser or finer; the GLOBAL limit still
 * bounds everything. This is a rate-limit key only: it is hashed before storage and is never used for authorisation or an IP allowlist.
 */
export function webhookIdentity(headers: Headers, trustedProxyHops: number): string {
  if (trustedProxyHops <= 0) return "unknown";
  const parts = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const candidate = parts[parts.length - trustedProxyHops];
  return candidate && isIP(candidate) ? candidate : "unknown";
}
