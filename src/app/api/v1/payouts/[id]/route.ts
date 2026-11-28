import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getPayout } from "@/server/services/commissions";

export const GET = protectedRoute(
  { permission: { module: "commission_payout", action: "view" } },
  async ({ session, params }) => getPayout(session.db, uuidParam(params, "id")),
);
