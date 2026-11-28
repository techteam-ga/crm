import { exportFormatSchema, gatewayListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { onlinePaymentsTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = gatewayListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Online payments export (xlsx / pdf); same filters + permission as GET /pg/transactions; audited. */
export const GET = protectedRoute(
  { permission: { module: "online_payments", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await onlinePaymentsTable(session.db, filters), format, session.authUserId, meta);
  },
);
