import { payoutRejectSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { payoutReject } from "@/server/services/commissions";

/** Reject a payout before it is payable; the reason is mandatory and the lines return to "generated". */
export const POST = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, anyAction: ["payout.verify", "payout.approve"], body: payoutRejectSchema },
  async ({ session, params, body }) =>
    payoutReject(session.db, uuidParam(params, "id"), body.reason),
);
