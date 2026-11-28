import type { Metadata } from "next";
import { ProjectsView } from "@/components/features/projects/projects-view";
import { PageHeader } from "@/components/ui";
import { PLOT_PANELS } from "@/lib/plots";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { listProjects } from "@/server/services/projects";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
  const session = await requirePageSession({ module: "plots", panels: PLOT_PANELS });
  const projects = await listProjects(session.db);
  return (
    <div>
      <PageHeader title="Projects" description="Projects and their plot counts." />
      <ProjectsView
        projects={projects}
        canAdd={can(session.access, "plots", "add")}
        canEdit={can(session.access, "plots", "edit")}
        canDelete={can(session.access, "plots", "delete")}
      />
    </div>
  );
}
