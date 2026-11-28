import { exportFormatSchema, paymentCollectQuerySchema } from "@/lib/schemas";
import { paymentCollectTable } from "@/server/exports/finance";
import { exportResponse } from "@/server/exports/respond";
import { protectedRoute } from "@/server/http/handler";

const query = paymentCollectQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Payment Collect export (xlsx / pdf): same filters + permission as the screen; audited. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await paymentCollectTable(session.db, filters), format, session.authUserId, meta);
  },
);
