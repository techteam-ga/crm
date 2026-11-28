import { gatewayListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listGatewayTransactions } from "@/server/services/gateway";

/** SRS §14 GET /pg/transactions — the reconciliation list (P18). RLS: online_payments.view with scope all. */
export const GET = protectedRoute(
  { permission: { module: "online_payments", action: "view" }, query: gatewayListQuerySchema },
  async ({ session, query }) => listGatewayTransactions(session.db, query),
);
