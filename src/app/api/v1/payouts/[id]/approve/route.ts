import { protectedRoute, uuidParam } from "@/server/http/handler";
import { payoutApprove } from "@/server/services/commissions";

/** Payout stage move. The permission (action), the stage order and the separation of duties are enforced by the database function. */
export const POST = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, anyAction: ["payout.approve"] },
  async ({ session, params }) => payoutApprove(session.db, uuidParam(params, "id")),
);
