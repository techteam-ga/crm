import { outstandingListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listOutstanding, outstandingTotals } from "@/server/services/outstanding";

/** Outstanding & Overdue (FR-ACC-008). Needs accounts.view; rows come from the security_invoker view, so a caller only sees what their scope allows. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: outstandingListQuerySchema },
  async ({ session, query }) => {
    const { page, ...filters } = query;
    const [list, totals] = await Promise.all([
      listOutstanding(session.db, { ...filters, page }),
      outstandingTotals(session.db, filters),
    ]);
    return { ...list, totals };
  },
);
