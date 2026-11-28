import { associateLoginLinkSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { setAssociateLogin } from "@/server/services/associates";

/**
 * Links (or, with userId = null, unlinks) the existing advisor-panel login that IS this associate. Super Admin only (as for customer logins):
 * the link decides whose own profile a login can see. It never creates a login and never changes the user's role or permissions.
 */
export const PUT = protectedRoute(
  { superAdminOnly: true, body: associateLoginLinkSchema },
  async ({ session, params, body }) =>
    setAssociateLogin(session.db, uuidParam(params, "id"), body.userId),
);
