import Link from "next/link";
import { Card, CardHeader, EmptyState } from "@/components/ui";
import { PLOT_STATUSES, PLOT_STATUS_LABEL, type ProjectView, type StatusCounts } from "@/lib/plots";
import { DOT_CLASS, PlotStatusBar, StatusCountChips } from "./status";

/** Plot Status Board (P07): plots per status, overall and per project. Read-only; Export arrives with the reports release. */
export function StatusBoard({
  projects,
  totals,
  totalPlots,
}: {
  projects: ProjectView[];
  totals: StatusCounts;
  totalPlots: number;
}) {
  if (projects.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No projects yet"
          description="The board fills in once projects and plots exist."
        />
      </Card>
    );
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title={`All projects · ${totalPlots} plot${totalPlots === 1 ? "" : "s"}`} />
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {PLOT_STATUSES.map((s) => (
            <li key={s} className="border-line bg-page/60 rounded-lg border p-3">
              <div className="text-muted-ink flex items-center gap-2 text-[13px] font-medium">
                <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${DOT_CLASS[s]}`} />
                {PLOT_STATUS_LABEL[s]}
              </div>
              <div
                className="text-kpi mt-1 tabular-nums"
                aria-label={`${PLOT_STATUS_LABEL[s]} plots`}
              >
                {totals[s]}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <ul className="grid gap-4 md:grid-cols-2">
        {projects.map((p) => (
          <li key={p.id}>
            <Card className="h-full">
              <CardHeader
                title={p.name}
                action={<span className="text-muted text-[13px]">{p.totalPlots} plots</span>}
              />
              {p.location && (
                <p className="text-muted -mt-2 mb-3 text-[13px] [overflow-wrap:anywhere]">
                  {p.location}
                </p>
              )}
              <PlotStatusBar counts={p.counts} className="mb-3" />
              <StatusCountChips counts={p.counts} all />
              <Link
                href={`/plots/layout?project=${p.id}`}
                className="text-primary mt-3 inline-block text-[14px] font-medium hover:underline"
              >
                Open layout
              </Link>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
