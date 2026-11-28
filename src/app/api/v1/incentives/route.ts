import { commissionQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { commissionTotals, listCommissions } from "@/server/services/commissions";

/** Incentive list (P30, FR-COM-009): the incentive lines only. */
export const GET = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, query: commissionQuerySchema },
  async ({ session, query }) => {
    const { page, ...rest } = query;
    void page;
    const q = { ...query, type: "incentive" as const };
    const [list, totals] = await Promise.all([
      listCommissions(session.db, q),
      commissionTotals(session.db, { ...rest, type: "incentive" }),
    ]);
    return { ...list, totals };
  },
);
