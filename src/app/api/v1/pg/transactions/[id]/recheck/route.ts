import { hasAction } from "@/lib/permissions";
import { getGatewayAdapter } from "@/server/gateway";
import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { adminGatewayRpc, recheckTransaction } from "@/server/services/gateway";

/** P18 "Re-check Status": needs the existing special action payment.reconcile. The server asks the gateway; nothing is taken from the browser. */
export const POST = protectedRoute(
  { permission: { module: "online_payments", action: "view" } },
  async ({ session, params }) => {
    if (!hasAction(session.access, "payment.reconcile"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const adapter = getGatewayAdapter();
    if (!adapter)
      throw new AppError(503, "GATEWAY_NOT_CONFIGURED", "Online payments are not configured.");
    return recheckTransaction(
      { db: session.db, adapter, rpc: adminGatewayRpc },
      uuidParam(params, "id"),
      session.authUserId,
    );
  },
);
