import { redApprovalListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listRedApprovals } from "@/server/services/emi";

/** SRS §14 GET /emi/red-approvals — Red cases (visible with EMI view; deciding needs the emi_red.approve action). */
export const GET = protectedRoute(
  { permission: { module: "emi", action: "view" }, query: redApprovalListQuerySchema },
  async ({ session, query }) => listRedApprovals(session.db, query),
);
