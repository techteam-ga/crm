import "server-only";
import { sharedFakeGateway } from "./fake";
import type { GatewayAdapter } from "./port";

/**
 * Adapter selection (SEC-07, CD-15 recommendation: configuration lives in server environment variables, never in the database).
 * 3E-A..D: only the FAKE adapter exists, it is refused in production, and there is NO real Razorpay adapter yet (3E-E).
 * With nothing configured the gateway is simply "not configured" and every online-payment route answers that, never a guess.
 */
export function getGatewayAdapter(): GatewayAdapter | null {
  if (process.env.PAYMENT_GATEWAY_ADAPTER === "fake" && process.env.NODE_ENV !== "production")
    return sharedFakeGateway();
  return null;
}

export const gatewayAdapterName = (): "fake" | "none" => (getGatewayAdapter() ? "fake" : "none");
