import type { Metadata } from "next";
import { RefundsView } from "@/components/features/cancellations/refunds-view";
import { PageHeader } from "@/components/ui";
import { RECORD_REFUND_ACTION } from "@/lib/cancellations";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { hasAction } from "@/lib/permissions";
import { refundListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listRefunds } from "@/server/services/cancellations";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Refunds" };

/** Refunds (BRD P19). accounts.view to see; recording a part is the existing refund flow on the case (action cancellation.record_refund). */
export default async function RefundsPage({ searchParams }: PageProps<"/refunds">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  const parsed = refundListQuerySchema.safeParse(
    queryParams(await searchParams, ["status", "project", "q", "from", "to", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listRefunds(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Refunds"
        description="Approved, refunded and remaining amounts for completed cancellations."
      />
      <RefundsView
        refunds={result.refunds}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        totals={result.totals}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canRecord={session.role.isSystem || hasAction(session.access, RECORD_REFUND_ACTION)}
      />
    </div>
  );
}
