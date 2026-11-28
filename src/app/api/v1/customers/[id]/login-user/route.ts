import { customerLoginLinkSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { setCustomerLogin } from "@/server/services/customers";

/**
 * Links (or, with userId = null, unlinks) the application user that IS this customer. Super Admin only — linking grants that user
 * access to this customer's data. It never CREATES a login (timing of customer logins is an open client decision). Provisional.
 */
export const PUT = protectedRoute(
  { superAdminOnly: true, body: customerLoginLinkSchema },
  async ({ session, params, body }) =>
    setCustomerLogin(session.db, uuidParam(params, "id"), body.userId),
);
