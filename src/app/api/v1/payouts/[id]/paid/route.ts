import { payoutPaidSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { payoutPaid } from "@/server/services/commissions";

/** Mark Paid: payment date and reference are mandatory. */
export const POST = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, anyAction: ["payout.pay"], body: payoutPaidSchema },
  async ({ session, params, body }) => payoutPaid(session.db, uuidParam(params, "id"), body),
);
