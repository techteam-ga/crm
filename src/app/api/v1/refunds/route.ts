import { refundListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listRefunds } from "@/server/services/cancellations";

/**
 * GET /refunds (BRD P19): COMPLETED cancellation cases with their derived refund status (approved / refunded / remaining). Needs accounts.view
 * (the same permission RLS applies to the refund tables). Recording a refund part stays POST /cancellations/{id}/refunds (action
 * cancellation.record_refund, enforced again by the database): there is deliberately no second write path here.
 */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: refundListQuerySchema },
  async ({ session, query }) => listRefunds(session.db, query),
);
