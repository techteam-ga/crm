import type { Metadata } from "next";
import { EmiTabs } from "@/components/features/emi/emi-view";
import {
  RedApprovalsFilters,
  RedApprovalsPager,
} from "@/components/features/emi/red-approvals-filters";
import { RedApprovalsView } from "@/components/features/emi/red-approvals-view";
import { PageHeader } from "@/components/ui";
import { EMI_PANELS } from "@/lib/emi";
import { hasAction } from "@/lib/permissions";
import { redApprovalListQuerySchema } from "@/lib/schemas";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../../query-params";
import { requirePageSession } from "@/server/auth/page-guard";
import { listRedApprovals } from "@/server/services/emi";

export const metadata: Metadata = { title: "Red approvals" };

export default async function RedApprovalsPage({
  searchParams,
}: PageProps<"/emi/red-approvals">) {
  const session = await requirePageSession({ module: "emi", panels: EMI_PANELS });
  const parsed = redApprovalListQuerySchema.safeParse(
    queryParams(await searchParams, ["decision", "q", "project", "from", "to", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listRedApprovals(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Red approvals"
        description="Bookings with 3 consecutive missed EMIs, awaiting a Super Admin decision."
      />
      <EmiTabs active="red" />
      <RedApprovalsFilters
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      />
      <RedApprovalsView
        items={result.items}
        canDecide={hasAction(session.access, "emi_red.approve")}
        canOpenCase={session.role.isSystem}
      />
      <RedApprovalsPager filters={filters} total={result.total} pageSize={result.pageSize} />
    </div>
  );
}
