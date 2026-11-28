import type { Metadata } from "next";
import { PlotsTabs } from "@/components/features/plots/plots-tabs";
import { PlotsView, ProjectPicker } from "@/components/features/plots/plots-view";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { pickProject, PLOT_PANELS } from "@/lib/plots";
import { plotListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listPlots } from "@/server/services/plots";
import { listProjects } from "@/server/services/projects";

export const metadata: Metadata = { title: "Plots" };

export default async function PlotsPage({ searchParams }: PageProps<"/plots">) {
  const session = await requirePageSession({ module: "plots", panels: PLOT_PANELS });
  const sp = await searchParams;
  const projects = await listProjects(session.db);
  const project = pickProject(projects, sp.project);
  const raw: Record<string, string> = {};
  for (const k of ["q", "status", "corner", "page"]) {
    const v = Array.isArray(sp[k]) ? sp[k][0] : sp[k];
    if (typeof v === "string" && v) raw[k] = v;
  }
  const parsed = plotListQuerySchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : { page: 1 };
  const result = project ? await listPlots(session.db, project.id, filters) : null;

  return (
    <div>
      <PageHeader title="Plots" description="Plot inventory by project." />
      <PlotsTabs active="list" projectId={project?.id} />
      {!project ? (
        <Card className="p-0">
          <EmptyState
            title="No projects yet"
            description="Plots are added inside a project. Add a project first."
          />
        </Card>
      ) : (
        <>
          <ProjectPicker projects={projects} value={project.id} basePath="/plots" />
          <PlotsView
            projectId={project.id}
            plots={result?.plots ?? []}
            total={result?.total ?? 0}
            pageSize={result?.pageSize ?? 50}
            filters={filters}
            canAdd={can(session.access, "plots", "add")}
            canEdit={can(session.access, "plots", "edit")}
          />
        </>
      )}
    </div>
  );
}
