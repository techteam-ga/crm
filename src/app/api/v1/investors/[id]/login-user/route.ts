import { investorLoginLinkSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { setInvestorLogin } from "@/server/services/career";

/** Link / unlink the investor's login (Super Admin only). */
export const PUT = protectedRoute(
  { superAdminOnly: true, body: investorLoginLinkSchema },
  async ({ session, params, body }) =>
    setInvestorLogin(session.db, uuidParam(params, "id"), body.userId),
);
