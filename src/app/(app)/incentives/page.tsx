import type { Metadata } from "next";
import { CommissionStatement } from "@/components/features/sales-team/commission-statement";
import { PageHeader } from "@/components/ui";
import { scopeOf } from "@/lib/permissions";
import { commissionQuerySchema } from "@/lib/schemas";
import { SALES_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { commissionTotals, listCommissions } from "@/server/services/commissions";
import { queryParams, redirectPastLastPage } from "../query-params";

export const metadata: Metadata = { title: "Incentives" };

/** Incentives (P30, FR-COM-009): associates who reached the individual target earn the per-plot incentive for the eligible plots. */
export default async function IncentivesPage({ searchParams }: PageProps<"/incentives">) {
  const session = await requirePageSession({ module: "commission_payout", panels: SALES_PANELS });
  const parsed = commissionQuerySchema.safeParse(
    queryParams(await searchParams, ["q", "status", "from", "to", "page"]),
  );
  const f = { ...(parsed.success ? parsed.data : { page: 1 }), type: "incentive" as const };
  const { page: _page, associate: _a, ...rest } = f;
  void _page;
  void _a;
  const [list, totals] = await Promise.all([
    listCommissions(session.db, { ...rest, page: f.page }),
    commissionTotals(session.db, rest),
  ]);
  const { type: _t, ...kept } = f;
  void _t;
  redirectPastLastPage("/incentives", kept, f.page, list.total, list.pageSize);
  const ownOnly = scopeOf(session.access, "commission_payout") === "own";
  return (
    <div>
      <PageHeader
        title={ownOnly ? "My Incentives" : "Incentives"}
        description="Earned per eligible plot once the rank's individual sales target is reached."
      />
      <CommissionStatement
        basePath="/incentives"
        fixedType="incentive"
        lines={list.lines}
        total={list.total}
        pageSize={list.pageSize}
        totals={totals}
        filters={f}
        showEarner={!ownOnly}
        emptyTitle="No incentive earned yet"
        emptyDescription="Incentives appear once an associate reaches the individual sales target of their rank."
      />
    </div>
  );
}
