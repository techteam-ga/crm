import { can } from "@/lib/permissions";
import { gatewayOrderCreateSchema } from "@/lib/schemas";
import { getGatewayAdapter } from "@/server/gateway";
import { AppError } from "@/server/http/errors";
import { json, protectedRoute } from "@/server/http/handler";
import { adminGatewayRpc, createGatewayOrder } from "@/server/services/gateway";

/**
 * SRS §14 POST /pg/orders. Temporary implementation constraint (who may start an online payment before the Customer Portal is an OPEN
 * client decision): the same gate as a manual payment (accounts.add) plus online_payments.view. The database re-checks everything.
 * 201 = a new order, 200 = the same request was already made (idempotent replay).
 */
export const POST = protectedRoute(
  { permission: { module: "accounts", action: "add" }, body: gatewayOrderCreateSchema },
  async ({ session, body }) => {
    if (!can(session.access, "online_payments", "view"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const adapter = getGatewayAdapter();
    if (!adapter)
      throw new AppError(503, "GATEWAY_NOT_CONFIGURED", "Online payments are not configured.");
    const r = await createGatewayOrder({ db: session.db, adapter, rpc: adminGatewayRpc }, body);
    return json(r, r.replayed ? 200 : 201);
  },
);
