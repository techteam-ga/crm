import { protectedRoute, uuidParam } from "@/server/http/handler";
import { payoutPayable } from "@/server/services/commissions";

/** Payout stage move. The permission (action), the stage order and the separation of duties are enforced by the database function. */
export const POST = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, anyAction: ["payout.pay"] },
  async ({ session, params }) => payoutPayable(session.db, uuidParam(params, "id")),
);
