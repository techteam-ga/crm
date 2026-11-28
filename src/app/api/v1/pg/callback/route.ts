import { NextResponse } from "next/server";
import { can } from "@/lib/permissions";
import { gatewayCallbackSchema } from "@/lib/schemas";
import { getGatewayAdapter } from "@/server/gateway";
import { callbackTiers } from "@/server/gateway/http";
import { gatewayLimits } from "@/server/gateway/limits";
import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";
import { checkTiered, RateLimiterUnavailable } from "@/server/security/shared-rate-limit";
import { adminGatewayRpc, handleCheckoutCallback } from "@/server/services/gateway";

/**
 * The browser's checkout response (INFORMATIONAL). A valid checkout signature moves the order toward `pending`; money is posted only if the
 * SERVER confirms the capture with the gateway or the verified webhook arrives. An invalid signature is refused and changes nothing.
 *
 * Hardening (Week 3E): JSON only, hard 4 KiB body cap, strict keys (no unknown or repeated field), and a SHARED rate limit keyed by the signed-in user
 * (global bucket first). Order: session -> permission -> body (bounded) -> adapter configured -> rate limit -> checkout signature -> database.
 * If the limiter is unavailable the request is refused (503): nothing is verified, noted or posted. The callback alone can never create money.
 */
export const POST = protectedRoute(
  {
    permission: { module: "online_payments", action: "view" },
    body: gatewayCallbackSchema,
    bodyLimit: { maxBytes: gatewayLimits().callbackMaxBytes, strictJson: true },
  },
  async ({ session, body }) => {
    if (!can(session.access, "accounts", "add"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const adapter = getGatewayAdapter();
    if (!adapter)
      throw new AppError(503, "GATEWAY_NOT_CONFIGURED", "Online payments are not configured.");
    try {
      const gate = await checkTiered(callbackTiers(), session.authUserId);
      if (!gate.allowed)
        return NextResponse.json(
          { error: { code: "RATE_LIMITED", message: "Too many attempts. Please wait a moment." } },
          {
            status: 429,
            headers: { "Cache-Control": "no-store", "Retry-After": String(gate.retryAfterSeconds) },
          },
        );
    } catch (e) {
      if (e instanceof RateLimiterUnavailable) {
        console.error("PG_RATE_LIMITER_UNAVAILABLE");
        throw new AppError(503, "TEMPORARILY_UNAVAILABLE", "Please retry later.");
      }
      throw e;
    }
    return handleCheckoutCallback({ adapter, rpc: adminGatewayRpc }, body);
  },
);
