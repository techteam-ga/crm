import { cancellationApproveSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { approveCase } from "@/server/services/cancellations";

/** One Super Admin approval covers the cancellation and the calculated refund amount. It does NOT cancel the booking or release the plot. */
export const POST = protectedRoute(
  { superAdminOnly: true, body: cancellationApproveSchema },
  async ({ session, params, body }) =>
    approveCase(session.db, uuidParam(params, "id"), body.remark),
);
