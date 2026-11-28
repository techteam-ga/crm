import type { Metadata } from "next";
import { PlotsTabs } from "@/components/features/plots/plots-tabs";
import { StatusBoard } from "@/components/features/plots/status-board";
import { PageHeader } from "@/components/ui";
import { PLOT_PANELS } from "@/lib/plots";
import { requirePageSession } from "@/server/auth/page-guard";
import { statusBoard } from "@/server/services/projects";

export const metadata: Metadata = { title: "Plot status board" };

export default async function PlotStatusBoardPage() {
  const session = await requirePageSession({ module: "plots", panels: PLOT_PANELS });
  const board = await statusBoard(session.db);
  return (
    <div>
      <PageHeader title="Plot Status Board" description="Plot counts by status, per project." />
      <PlotsTabs active="board" />
      <StatusBoard projects={board.projects} totals={board.totals} totalPlots={board.totalPlots} />
    </div>
  );
}
