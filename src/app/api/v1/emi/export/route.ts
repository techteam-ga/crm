import { exportFormatSchema, emiListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { emiTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = emiListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** EMI list export (xlsx / pdf); same filters + permission as GET /emi; audited. */
export const GET = protectedRoute(
  { permission: { module: "emi", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await emiTable(session.db, filters), format, session.authUserId, meta);
  },
);
