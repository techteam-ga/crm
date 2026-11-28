import { commissionQuerySchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { commissionTotals, listCommissions } from "@/server/services/commissions";

/** Commission statement of ONE associate (FR-COM-007). An associate outside the caller's scope simply has no visible lines. */
export const GET = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, query: commissionQuerySchema },
  async ({ session, params, query }) => {
    const associate = uuidParam(params, "id");
    const { page, ...rest } = query;
    void page;
    const [list, totals] = await Promise.all([
      listCommissions(session.db, { ...query, associate }),
      commissionTotals(session.db, { ...rest, associate }),
    ]);
    return { ...list, totals };
  },
);
