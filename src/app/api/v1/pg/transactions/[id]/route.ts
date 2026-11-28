import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getGatewayTransaction } from "@/server/services/gateway";

export const GET = protectedRoute(
  { permission: { module: "online_payments", action: "view" } },
  async ({ session, params }) => getGatewayTransaction(session.db, uuidParam(params, "id")),
);
