import type { Metadata } from "next";
import { GeneratePayoutsButton } from "@/components/features/sales-team/generate-payouts-button";
import { PayoutsView } from "@/components/features/sales-team/payouts-view";
import { PageHeader } from "@/components/ui";
import { hasAction, scopeOf } from "@/lib/permissions";
import { payoutQuerySchema } from "@/lib/schemas";
import { SALES_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { listPayouts } from "@/server/services/commissions";
import { queryParams, redirectPastLastPage } from "../query-params";

export const metadata: Metadata = { title: "Payouts" };

/** Payout Requests / Status (P31, FR-PAY-001): Generated → Verified → Approved → Payable → Paid. */
export default async function PayoutsPage({ searchParams }: PageProps<"/payouts">) {
  const session = await requirePageSession({ module: "commission_payout", panels: SALES_PANELS });
  const parsed = payoutQuerySchema.safeParse(
    queryParams(await searchParams, ["q", "status", "from", "to", "page"]),
  );
  const f = parsed.success ? parsed.data : { page: 1 };
  const { associate: _a, ...filters } = f;
  void _a;
  const r = await listPayouts(session.db, filters);
  redirectPastLastPage("/payouts", filters, filters.page, r.total, r.pageSize);
  const ownOnly = scopeOf(session.access, "commission_payout") === "own";
  return (
    <div>
      <PageHeader
        title={ownOnly ? "My Payouts" : "Payouts"}
        description="Commission payouts and their approval stage."
        action={hasAction(session.access, "payout.generate") ? <GeneratePayoutsButton /> : undefined}
      />
      <PayoutsView
        payouts={r.payouts}
        total={r.total}
        pageSize={r.pageSize}
        filters={filters}
        showAssociate={!ownOnly}
      />
    </div>
  );
}
