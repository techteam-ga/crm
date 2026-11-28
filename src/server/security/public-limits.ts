import "server-only";
import { gatewayLimits, webhookIdentity } from "@/server/gateway/limits";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { AppError } from "@/server/http/errors";
import { DatabaseRateLimiter, RateLimiterUnavailable, checkTiered } from "./shared-rate-limit";

/**
 * Shared (database-backed) throttle for the PUBLIC associate endpoints (Sponsor Code check and Join Form). Operational defaults, not business rules.
 * Keyed by the client address (same trusted-proxy rule as the gateway webhook). Fails CLOSED: if the limiter is down the request is refused (503).
 */
const rpc = async (fn: "rpc_rate_limit_hit", args: Record<string, unknown>) => {
  const { data, error } = await createSupabaseAdminClient().rpc(fn as never, args as never);
  if (error) throw error;
  return data;
};
const num = (name: string, def: number) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : def;
};

export async function enforcePublicLimit(
  req: { headers: Headers },
  kind: "sponsor_check" | "associate_join",
) {
  const perIp =
    kind === "associate_join" ? num("JOIN_RATE_LIMIT", 10) : num("SPONSOR_CHECK_RATE_LIMIT", 30);
  const windowSeconds = kind === "associate_join" ? 600 : 60;
  const tiers = {
    global: new DatabaseRateLimiter({
      bucket: `${kind}_global`,
      limit: perIp * 40,
      windowSeconds,
      rpc: rpc as never,
    }),
    perIdentity: new DatabaseRateLimiter({
      bucket: kind,
      limit: perIp,
      windowSeconds,
      rpc: rpc as never,
    }),
  };
  try {
    const gate = await checkTiered(
      tiers,
      webhookIdentity(req.headers, gatewayLimits().trustedProxyHops),
    );
    if (!gate.allowed)
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many attempts. Please wait a moment and try again.",
      );
  } catch (e) {
    if (e instanceof RateLimiterUnavailable)
      throw new AppError(503, "TEMPORARILY_UNAVAILABLE", "Please try again later.");
    throw e;
  }
}
