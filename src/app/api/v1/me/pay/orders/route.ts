import { ownOrderSchema } from "@/lib/portal";
import { getGatewayAdapter } from "@/server/gateway";
import { AppError } from "@/server/http/errors";
import { json, protectedRoute } from "@/server/http/handler";
import { adminGatewayRpc } from "@/server/services/gateway";
import { myCustomer } from "@/server/services/portal";
import { createGatewayOrderOwn } from "@/server/services/portal-pay";

/**
 * POST /me/pay/orders (FR-PGW-002, BRD 8.3 Pay Now): start an online payment for the caller's OWN booking / instalment. The customer id is derived from
 * the login link and re-checked by the database function (data scope 'own'); a booking that is not the caller's is 404. FAKE gateway only.
 * 201 = a new order, 200 = the same request was already made (idempotent replay).
 */
export const POST = protectedRoute(
  { permission: { module: "online_payments", action: "add" }, body: ownOrderSchema },
  async ({ session, body }) => {
    const adapter = getGatewayAdapter();
    if (!adapter)
      throw new AppError(503, "GATEWAY_NOT_CONFIGURED", "Online payments are not configured.");
    const me = await myCustomer(session.db, session.authUserId);
    const r = await createGatewayOrderOwn(
      { db: session.db, adapter, rpc: adminGatewayRpc },
      { ...body, customerId: me.id },
    );
    return json(r, r.replayed ? 200 : 201);
  },
);
