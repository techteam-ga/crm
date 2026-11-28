import { associateDecisionSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { decideJoin } from "@/server/services/associates";

/**
 * Approve / reject a pending join request. The route needs associates.view; the database function is the authority and allows staff with
 * associates.edit + scope all OR the sponsor / any upline of the sponsor (owner decision 2026-11-21).
 */
export const POST = protectedRoute(
  { permission: { module: "associates", action: "view" }, body: associateDecisionSchema },
  async ({ session, params, body }) => decideJoin(session.db, uuidParam(params, "id"), body),
);
