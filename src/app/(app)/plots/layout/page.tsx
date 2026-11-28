import type { Metadata } from "next";
import { PlotLayoutView } from "@/components/features/plots/plot-layout";
import { PlotsTabs } from "@/components/features/plots/plots-tabs";
import { ProjectPicker } from "@/components/features/plots/plots-view";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { pickProject, PLOT_PANELS } from "@/lib/plots";
import { requirePageSession } from "@/server/auth/page-guard";
import { plotEmiIndicators } from "@/server/services/emi";
import { projectLayout } from "@/server/services/plots";
import { listProjects } from "@/server/services/projects";

export const metadata: Metadata = { title: "Plot layout" };

export default async function PlotLayoutPage({ searchParams }: PageProps<"/plots/layout">) {
  const session = await requirePageSession({ module: "plots", panels: PLOT_PANELS });
  const sp = await searchParams;
  const projects = await listProjects(session.db);
  const project = pickProject(projects, sp.project);
  const layout = project ? await projectLayout(session.db, project.id) : null;
  // FR-EMI-005: a secondary EMI dot per active booked EMI plot (existing RLS-scoped data; nothing for roles without EMI access).
  const emi =
    layout && can(session.access, "emi", "view")
      ? await plotEmiIndicators(
          session.db,
          layout.plots.filter((p) => p.status === "booked").map((p) => p.id),
        )
      : {};
  return (
    <div>
      <PageHeader title="Plot Layout" description="Colour-coded plots by status." />
      <PlotsTabs active="layout" projectId={project?.id} />
      {!project || !layout ? (
        <Card className="p-0">
          <EmptyState
            title="No projects yet"
            description="Add a project and its plots to see the layout."
          />
        </Card>
      ) : (
        <>
          <ProjectPicker projects={projects} value={project.id} basePath="/plots/layout" />
          <PlotLayoutView
            plots={layout.plots}
            canEdit={can(session.access, "plots", "edit")}
            canReserve={can(session.access, "bookings", "add")}
            emi={emi}
          />
        </>
      )}
    </div>
  );
}
