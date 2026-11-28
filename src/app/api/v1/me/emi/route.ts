import { protectedRoute } from "@/server/http/handler";
import { myCustomer, myEmi } from "@/server/services/portal";

/** BRD §14 GET /me/emi: own EMI plan month by month, with the derived colour (FR-CPT-002). */
export const GET = protectedRoute(
  { permission: { module: "emi", action: "view" } },
  async ({ session }) => {
    const me = await myCustomer(session.db, session.authUserId);
    return { customer: me, plans: await myEmi(session.db, me.id) };
  },
);
