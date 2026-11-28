import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PlotDetail } from "@/components/features/plots/plot-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { PLOT_PANELS } from "@/lib/plots";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { plotEmiIndicators } from "@/server/services/emi";
import { getPlot } from "@/server/services/plots";

export const metadata: Metadata = { title: "Plot details" };

export default async function PlotDetailPage({ params }: PageProps<"/plots/[id]">) {
  const session = await requirePageSession({ module: "plots", panels: PLOT_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const found = await getPlot(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  // FR-EMI-005: existing EMI health for an active booked EMI plot, through the caller's own RLS-scoped client (nothing for roles without EMI access).
  const emi = can(session.access, "emi", "view")
    ? ((await plotEmiIndicators(session.db, [found.plot.id]))[found.plot.id] ?? null)
    : null;
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[
              { label: "Plots", href: `/plots?project=${found.plot.projectId}` },
              { label: found.plot.plotNo },
            ]}
          />
        }
        title={`Plot ${found.plot.plotNo}`}
        description={found.project ? found.project.name : undefined}
      />
      <PlotDetail
        plot={found.plot}
        project={found.project}
        canEdit={can(session.access, "plots", "edit")}
        canReserve={can(session.access, "bookings", "add")}
        emi={emi}
      />
    </div>
  );
}
