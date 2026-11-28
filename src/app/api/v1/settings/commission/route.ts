import { protectedRoute } from "@/server/http/handler";
import { listCommissionSettings, listRankRules } from "@/server/services/commissions";

/** Commission Rules / Promotion Targets (P37, P38): Super Admin only. */
export const GET = protectedRoute({ superAdminOnly: true }, async ({ session }) => ({
  ranks: await listRankRules(session.db),
  settings: await listCommissionSettings(session.db),
}));
