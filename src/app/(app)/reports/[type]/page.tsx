import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReportsView, ReportTabs } from "@/components/features/reports/reports-view";
import { PageHeader } from "@/components/ui";
import { LANDING_PATH } from "@/lib/constants";
import { canViewReport, isReportType, REPORTS, visibleReports } from "@/lib/reports";
import { reportQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listProjects } from "@/server/services/projects";
import { runReport } from "@/server/services/reports";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Reports" };

/** One report (P33). Needs reports.view + the report's own action + view on the data it reads; every row is read through the viewer's RLS scope. */
export default async function ReportPage({ params, searchParams }: PageProps<"/reports/[type]">) {
  const { type } = await params;
  if (!isReportType(type)) notFound();
  const session = await requirePageSession({ module: "reports" });
  if (!canViewReport(session.access, type)) redirect(LANDING_PATH);
  const parsed = reportQuerySchema.safeParse(
    queryParams(await searchParams, ["project", "from", "to", "q", "status", "page"]),
  );
  const { page, ...filters } = parsed.success ? parsed.data : { page: 1 };
  const [report, projects] = await Promise.all([
    runReport(session.db, type, filters, page),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader title="Reports" description={REPORTS[type].description} />
      <ReportTabs reports={visibleReports(session.access)} active={type} />
      <ReportsView
        report={report}
        filters={{ ...filters, page }}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        basePath={`/reports/${type}`}
        exportEndpoint={`/reports/${type}`}
      />
    </div>
  );
}
