import type { Metadata } from "next";
import { ArrowRight, LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ProjectDetailActions } from "@/components/features/projects/project-detail-actions";
import { StatusCountChips } from "@/components/features/plots/status";
import { Breadcrumb, buttonVariants, Card, CardHeader, PageHeader } from "@/components/ui";
import { PlotStatusBar } from "@/components/features/plots/status";
import { can } from "@/lib/permissions";
import { PLOT_PANELS } from "@/lib/plots";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getProject } from "@/server/services/projects";

export const metadata: Metadata = { title: "Project details" };

export default async function ProjectDetailPage({ params }: PageProps<"/projects/[id]">) {
  const session = await requirePageSession({ module: "plots", panels: PLOT_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const project = await getProject(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb items={[{ label: "Projects", href: "/projects" }, { label: project.name }]} />
        }
        title={project.name}
        description={project.location ?? "No location recorded"}
        action={
          <ProjectDetailActions
            project={project}
            canEdit={can(session.access, "plots", "edit")}
            canDelete={can(session.access, "plots", "delete")}
          />
        }
      />
      <Card className="mb-4">
        <CardHeader title={`Plots · ${project.totalPlots}`} description="Inventory by status" />
        <PlotStatusBar counts={project.counts} className="mb-3" />
        <StatusCountChips counts={project.counts} all />
        <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
          <Link
            href={`/plots?project=${project.id}`}
            className={buttonVariants({ variant: "outline", className: "group shadow-sm" })}
          >
            <List className="h-4 w-4" /> Plot list
            <ArrowRight className="ml-auto h-4 w-4 transition-transform group-hover:translate-x-0.5 sm:ml-0" />
          </Link>
          <Link
            href={`/plots/layout?project=${project.id}`}
            className={buttonVariants({ variant: "outline", className: "group shadow-sm" })}
          >
            <LayoutGrid className="h-4 w-4" /> Plot layout
            <ArrowRight className="ml-auto h-4 w-4 transition-transform group-hover:translate-x-0.5 sm:ml-0" />
          </Link>
        </div>
      </Card>
    </div>
  );
}
