import { rankRulesSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { updateRankRules } from "@/server/services/commissions";

/** Save one rank's commission % / review period / promotion criteria (Super Admin only; audited by the database). */
export const PUT = protectedRoute(
  { superAdminOnly: true, body: rankRulesSchema },
  async ({ session, params, body }) => updateRankRules(session.db, uuidParam(params, "id"), body),
);
