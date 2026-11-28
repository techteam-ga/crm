import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getGatewayTransaction } from "@/server/services/gateway";
import { myCustomer } from "@/server/services/portal";

/** Status of one of the caller's OWN online payments (RLS scope 'own' + the derived customer). */
export const GET = protectedRoute(
  { permission: { module: "online_payments", action: "add" } },
  async ({ session, params }) => {
    const me = await myCustomer(session.db, session.authUserId);
    const tx = await getGatewayTransaction(session.db, uuidParam(params, "id"));
    if (tx.customerId !== me.id) throw new AppError(404, "NOT_FOUND", "Online payment not found.");
    return tx;
  },
);
