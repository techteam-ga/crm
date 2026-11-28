"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants, DetailItem, Dialog } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  fmtNumber,
  PLOT_STATUSES,
  PLOT_STATUS_LABEL,
  type PlotStatus,
  type PlotView,
} from "@/lib/plots";
import type { PlotEmiIndicator } from "@/lib/emi";
import { emiAriaLabel, EmiTileDot, PlotEmiSection } from "./plot-emi";
import { DOT_CLASS, PlotStatusBadge, TILE_CLASS } from "./status";

/**
 * Plot Layout View (P06 / FR-PLT-003, 005) — Week-2 minimum: a colour-coded tile per plot (SRS Table 25), filterable by
 * status, with a details panel per plot. The SRS defines NO plot geometry (no coordinates / layout image), so tiles are an
 * ordered grid, not a spatial map; there is no GIS or map service. Reserve starts the booking flow (/bookings/new); status itself only ever changes inside the booking functions.
 */
export function PlotLayoutView({
  plots,
  canEdit,
  canReserve = false,
  emi = {},
}: {
  plots: PlotView[];
  canEdit: boolean;
  /** Holds bookings.add: offers "Reserve" on Available plots (P06). The server re-checks everything. */
  canReserve?: boolean;
  /** FR-EMI-005: plot id -> existing EMI health for active booked EMI plots the viewer may see. A secondary dot; never the plot status. */
  emi?: Record<string, PlotEmiIndicator>;
}) {
  const [only, setOnly] = useState<PlotStatus | null>(null);
  const [open, setOpen] = useState<PlotView | null>(null);
  const counts = Object.fromEntries(
    PLOT_STATUSES.map((s) => [s, plots.filter((p) => p.status === s).length]),
  ) as Record<PlotStatus, number>;
  const shown = only ? plots.filter((p) => p.status === only) : plots;

  return (
    <>
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={only === null ? "primary" : "outline"}
          aria-pressed={only === null}
          onClick={() => setOnly(null)}
        >
          All · {plots.length}
        </Button>
        {PLOT_STATUSES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={only === s ? "primary" : "outline"}
            aria-pressed={only === s}
            onClick={() => setOnly(only === s ? null : s)}
          >
            <span aria-hidden className={cn("h-2.5 w-2.5 rounded-full", DOT_CLASS[s])} />
            {PLOT_STATUS_LABEL[s]} · {counts[s]}
          </Button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="text-muted bg-card rounded-card border-line shadow-card border p-8 text-center">
          {plots.length === 0 ? "This project has no plots yet." : "No plots with this status."}
        </p>
      ) : (
        <ul
          className="bg-card rounded-card border-line shadow-card grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-2 border p-3 sm:p-4"
          aria-label="Plot layout"
        >
          {shown.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setOpen(p)}
                aria-label={`Plot ${p.plotNo}, ${PLOT_STATUS_LABEL[p.status]}${emi[p.id] ? `, ${emiAriaLabel(emi[p.id])}` : ""}${p.isCorner ? ", corner plot" : ""}`}
                className={cn(
                  "text-ink relative flex h-14 w-full flex-col items-center justify-center rounded-lg border px-1 text-center transition-transform hover:-translate-y-0.5 hover:shadow-sm",
                  TILE_CLASS[p.status],
                )}
              >
                <span className="max-w-full truncate text-[13px] font-semibold">{p.plotNo}</span>
                <span className="text-[11px] leading-tight">{PLOT_STATUS_LABEL[p.status]}</span>
                {emi[p.id] && <EmiTileDot emi={emi[p.id]} />}
                {p.isCorner && (
                  <span
                    aria-hidden
                    title="Corner plot"
                    className="bg-ink absolute top-0.5 right-0.5 rounded px-1 text-[9px] font-bold text-white"
                  >
                    C
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? `Plot ${open.plotNo}` : ""}
        footer={
          open && (
            <>
              <Button variant="outline" onClick={() => setOpen(null)}>
                Close
              </Button>
              {canReserve && open.status === "available" && (
                <Link
                  href={`/bookings/new?project=${open.projectId}&plot=${open.id}`}
                  className={buttonVariants({ variant: "gold" })}
                >
                  Reserve
                </Link>
              )}
              <Link href={`/plots/${open.id}`} className={buttonVariants()}>
                Open Plot
              </Link>
            </>
          )
        }
      >
        {open && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-6">
            <DetailItem label="Status">
              <PlotStatusBadge status={open.status} />
            </DetailItem>
            <DetailItem label="Size">{open.size ?? "—"}</DetailItem>
            <DetailItem label="Area">{fmtNumber(open.area)}</DetailItem>
            <DetailItem label="Rate">{fmtNumber(open.rate)}</DetailItem>
            <DetailItem label="Facing">{open.facing ?? "—"}</DetailItem>
            <DetailItem label="Corner plot">{open.isCorner ? "Yes" : "No"}</DetailItem>
            <DetailItem label="Premium Charges">{fmtNumber(open.premium)}</DetailItem>
          </dl>
        )}
        {open && emi[open.id] && <PlotEmiSection emi={emi[open.id]} compact />}
        {open && canEdit && (
          <p className="text-muted mt-4 text-[13px]">Use “Open Plot” to edit or block this plot.</p>
        )}
      </Dialog>
    </>
  );
}
