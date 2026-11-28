import { commissionQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { commissionTotals, listCommissions } from "@/server/services/commissions";

/** Commission lines + totals by type (P29). Visibility is decided by the database (all / own / downline). */
export const GET = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, query: commissionQuerySchema },
  async ({ session, query }) => {
    const { page, ...rest } = query;
    const [list, totals] = await Promise.all([
      listCommissions(session.db, query),
      commissionTotals(session.db, rest),
    ]);
    void page;
    return { ...list, totals };
  },
);
