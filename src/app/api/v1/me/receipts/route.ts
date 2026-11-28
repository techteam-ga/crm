import { portalPageSchema } from "@/lib/portal";
import { protectedRoute } from "@/server/http/handler";
import { myCustomer, myReceipts } from "@/server/services/portal";

/** BRD §14 GET /me/receipts (FR-CPT-004): own money receipts, newest first. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: portalPageSchema },
  async ({ session, query }) => {
    const me = await myCustomer(session.db, session.authUserId);
    return myReceipts(session.db, me.id, query.page);
  },
);
