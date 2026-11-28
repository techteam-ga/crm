import { StatusBadge } from "@/components/ui";
import { PLOT_STATUSES, PLOT_STATUS_LABEL, type PlotStatus, type StatusCounts } from "@/lib/plots";

export const PlotStatusBadge = ({ status }: { status: PlotStatus }) => (
  <StatusBadge tone={status}>{PLOT_STATUS_LABEL[status]}</StatusBadge>
);

/** Per-status counts as badges (zero counts hidden unless `all`). */
export function StatusCountChips({ counts, all = false }: { counts: StatusCounts; all?: boolean }) {
  const shown = PLOT_STATUSES.filter((s) => all || counts[s] > 0);
  if (shown.length === 0) return <span className="text-muted">No plots</span>;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Plots by status">
      {shown.map((s) => (
        <li key={s}>
          <StatusBadge tone={s}>
            {PLOT_STATUS_LABEL[s]} · {counts[s]}
          </StatusBadge>
        </li>
      ))}
    </ul>
  );
}

/** Colour coding for layout tiles (SRS Table 25). Literal class strings so Tailwind can see them. */
export const TILE_CLASS: Record<PlotStatus, string> = {
  available: "border-plot-available bg-plot-available/10",
  reserved: "border-plot-reserved bg-plot-reserved/10",
  booked: "border-plot-booked bg-plot-booked/20",
  sold: "border-plot-sold bg-plot-sold/10",
  blocked: "border-plot-blocked bg-plot-blocked/15",
  cancelled: "border-plot-cancelled bg-plot-cancelled/15",
};
export const DOT_CLASS: Record<PlotStatus, string> = {
  available: "bg-plot-available",
  reserved: "bg-plot-reserved",
  booked: "bg-plot-booked",
  sold: "bg-plot-sold",
  blocked: "bg-plot-blocked",
  cancelled: "bg-plot-cancelled",
};

/** Stacked status bar (colours from SRS Table 25). Decorative: the numbers are always shown beside it. */
export function PlotStatusBar({ counts, className }: { counts: StatusCounts; className?: string }) {
  const total = PLOT_STATUSES.reduce((n, s) => n + counts[s], 0);
  return (
    <div
      aria-hidden
      className={`bg-table-head flex h-2 overflow-hidden rounded-full ${className ?? ""}`}
    >
      {total > 0 &&
        PLOT_STATUSES.map((s) =>
          counts[s] > 0 ? (
            <span
              key={s}
              className={DOT_CLASS[s]}
              style={{ width: `${(counts[s] / total) * 100}%` }}
            />
          ) : null,
        )}
    </div>
  );
}
