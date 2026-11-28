import type { Metadata } from "next";
import { OutstandingView } from "@/components/features/payments/outstanding-view";
import { PageHeader } from "@/components/ui";
import { OUTSTANDING_PANELS } from "@/lib/outstanding";
import { outstandingListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listOutstanding, outstandingTotals } from "@/server/services/outstanding";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Outstanding & Overdue" };

export default async function OutstandingPage({ searchParams }: PageProps<"/outstanding">) {
  const session = await requirePageSession({ module: "accounts", panels: OUTSTANDING_PANELS });
  const parsed = outstandingListQuerySchema.safeParse(
    queryParams(await searchParams, ["project", "q", "from", "to", "state", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const { page, ...f } = filters;
  const [list, totals, projects] = await Promise.all([
    listOutstanding(session.db, { ...f, page }),
    outstandingTotals(session.db, f),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Outstanding & Overdue"
        description="What each booking still owes, and what is overdue."
      />
      <OutstandingView
        items={list.items}
        total={list.total}
        pageSize={list.pageSize}
        filters={filters}
        totals={totals}
        projects={projects.map((p) => ({ id: p.id, label: p.name }))}
      />
    </div>
  );
}
