import type { Metadata } from "next";
import { SalesView } from "@/components/features/sales-team/sales-view";
import { Alert, PageHeader } from "@/components/ui";
import { salesQuerySchema } from "@/lib/schemas";
import { SALES_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { listRankFilter } from "@/server/services/associates";
import { listProjects } from "@/server/services/projects";
import { pageSalesReport, salesReport } from "@/server/services/sales";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Sales" };

/** Sales Tracking (FR-SLS-001): by individual, team, rank, project and date range, within the viewer's data scope. */
export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const session = await requirePageSession({ module: "bookings", panels: SALES_PANELS });
  const raw = queryParams(await searchParams, ["view", "from", "to", "project", "rank", "page"]);
  const parsed = salesQuerySchema.safeParse(raw);
  // An invalid filter (e.g. From after To) shows a message and the unfiltered view of the same tab; it is never silently applied.
  const fallbackView: "individual" | "team" | "rank" | "project" =
    raw.view === "team" || raw.view === "rank" || raw.view === "project" ? raw.view : "individual";
  const filters = parsed.success ? parsed.data : { view: fallbackView, page: 1 };
  const filterError = parsed.success
    ? null
    : (parsed.error.issues[0]?.message ?? "Invalid filter.");
  const [report, projects, ranks] = await Promise.all([
    salesReport(session.db, filters).then((r) => pageSalesReport(r, filters.page)),
    listProjects(session.db).catch(() => []),
    listRankFilter(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title={session.role.panel === "advisor" ? "My Sales" : "Sales"}
        description="Confirmed bookings by associate, team, rank and project."
      />
      {filterError && (
        <Alert tone="error" className="mb-4" data-testid="sales-filter-error">
          {filterError}
        </Alert>
      )}
      <SalesView
        report={report}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        ranks={ranks}
      />
    </div>
  );
}
