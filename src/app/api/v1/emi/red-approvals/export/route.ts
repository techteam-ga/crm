import { exportFormatSchema, redApprovalListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { redApprovalsTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = redApprovalListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Red approvals export (xlsx / pdf); same filters + permission as the list; audited. */
export const GET = protectedRoute(
  { permission: { module: "emi", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await redApprovalsTable(session.db, filters), format, session.authUserId, meta);
  },
);
