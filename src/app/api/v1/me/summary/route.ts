import { protectedRoute } from "@/server/http/handler";
import { myCustomer, portalSummary } from "@/server/services/portal";

/** Customer dashboard widgets (BRD 8.3): own plots, next EMI due, EMI colour, last receipt. */
export const GET = protectedRoute(
  { permission: { module: "bookings", action: "view" } },
  async ({ session }) => {
    const me = await myCustomer(session.db, session.authUserId);
    return portalSummary(session.db, me);
  },
);
