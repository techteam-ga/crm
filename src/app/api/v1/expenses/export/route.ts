import { exportFormatSchema, expenseListQuerySchema } from "@/lib/schemas";
import { exportResponse } from "@/server/exports/respond";
import { expensesTable } from "@/server/exports/finance";
import { protectedRoute } from "@/server/http/handler";

const query = expenseListQuerySchema.omit({ page: true }).extend(exportFormatSchema.shape);

/** Project expenses export (xlsx / pdf); same filters + permission as GET /expenses; audited. */
export const GET = protectedRoute(
  { permission: { module: "expenses", action: "view" }, query },
  async ({ session, query: q, meta }) => {
    const { format, ...filters } = q;
    return exportResponse(await expensesTable(session.db, filters), format, session.authUserId, meta);
  },
);
