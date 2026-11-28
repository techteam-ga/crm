import type { Metadata } from "next";
import { CommissionStatement } from "@/components/features/sales-team/commission-statement";
import { PageHeader } from "@/components/ui";
import { scopeOf } from "@/lib/permissions";
import { commissionQuerySchema } from "@/lib/schemas";
import { SALES_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { commissionTotals, listCommissions } from "@/server/services/commissions";
import { queryParams, redirectPastLastPage } from "../query-params";

export const metadata: Metadata = { title: "Commission Statement" };

/** Commission Statement (P29, FR-COM-007): separate Direct / Leadership / Incentive / Sponsor lines. Whose lines are visible is decided by the database. */
export default async function CommissionsPage({ searchParams }: PageProps<"/commissions">) {
  const session = await requirePageSession({ module: "commission_payout", panels: SALES_PANELS });
  const parsed = commissionQuerySchema.safeParse(
    queryParams(await searchParams, ["q", "type", "status", "from", "to", "page"]),
  );
  const f = parsed.success ? parsed.data : { page: 1 };
  const { page: _page, associate: _a, ...rest } = f;
  void _page;
  void _a;
  const [list, totals] = await Promise.all([
    listCommissions(session.db, { ...rest, page: f.page }),
    commissionTotals(session.db, rest),
  ]);
  redirectPastLastPage("/commissions", f, f.page, list.total, list.pageSize);
  const ownOnly = scopeOf(session.access, "commission_payout") === "own";
  return (
    <div>
      <PageHeader
        title={ownOnly ? "My Commissions" : "Commission Statement"}
        description="Direct, leadership, incentive and investor sponsor commission."
      />
      <CommissionStatement
        basePath="/commissions"
        lines={list.lines}
        total={list.total}
        pageSize={list.pageSize}
        totals={totals}
        filters={f}
        showEarner={!ownOnly}
        emptyTitle="No commission yet"
        emptyDescription="Commission appears here when a booking with a selling associate is confirmed."
      />
    </div>
  );
}
