import { exportFormatSchema, paymentListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { paymentsTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = paymentListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Payments list export (xlsx / pdf): same filters + permission as GET /payments; audited. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await paymentsTable(session.db, filters), format, session.authUserId, meta);
  },
);
