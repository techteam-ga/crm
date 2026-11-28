import { commissionSettingSchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { updateCommissionSetting } from "@/server/services/commissions";

/** Save one numeric commission / career setting from the allow-list (Super Admin only). */
export const PUT = protectedRoute(
  { superAdminOnly: true, body: commissionSettingSchema },
  async ({ session, body }) => updateCommissionSetting(session.db, body.key, body.value),
);
