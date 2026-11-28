import { exportFormatSchema, outstandingListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { outstandingTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = outstandingListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Outstanding & Overdue export (xlsx / pdf): same filters + permission as GET /outstanding; audited. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await outstandingTable(session.db, filters), format, session.authUserId, meta);
  },
);
