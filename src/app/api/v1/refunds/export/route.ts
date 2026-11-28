import { exportFormatSchema, refundListQuerySchema } from "@/lib/schemas";
import { refundsTable } from "@/server/exports/finance";
import { exportResponse } from "@/server/exports/respond";
import { protectedRoute } from "@/server/http/handler";

const query = refundListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Refunds export (xlsx / pdf): same permission and filters as GET /refunds; audited. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await refundsTable(session.db, filters), format, session.authUserId, meta);
  },
);
