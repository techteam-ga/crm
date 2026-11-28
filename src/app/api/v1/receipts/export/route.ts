import { exportFormatSchema, receiptListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { receiptsTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = receiptListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Receipts list export (xlsx / pdf): BRD 10.3 linkage fields; same filters + permission as GET /receipts; audited. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await receiptsTable(session.db, filters), format, session.authUserId, meta);
  },
);
