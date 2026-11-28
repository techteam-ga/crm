"use client";

import { Ban, CheckCircle2, Pencil } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { Button, buttonVariants, Card, CardHeader, DetailItem } from "@/components/ui";
import type { PlotEmiIndicator } from "@/lib/emi";
import { fmtNumber, type PlotView } from "@/lib/plots";
import { PlotEmiSection } from "./plot-emi";
import { BlockDialog, PlotFormDialog } from "./plot-form";
import { PlotStatusBadge } from "./status";

/** Plot Details: every SRS plot attribute, status, and permission-aware actions (edit / block / unblock). */
export function PlotDetail({
  plot,
  project,
  canEdit,
  canReserve = false,
  emi = null,
}: {
  plot: PlotView;
  project: { id: string; name: string; location: string | null } | null;
  canEdit: boolean;
  canReserve?: boolean;
  /** FR-EMI-005: present only for an active booked EMI plot the viewer may see EMI for (the server decides; null otherwise). */
  emi?: PlotEmiIndicator | null;
}) {
  const [editing, setEditing] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const manual = plot.status === "available" || plot.status === "blocked";
  return (
    <>
      <Card>
        <CardHeader
          title="Plot details"
          action={
            (canEdit || (canReserve && plot.status === "available")) && (
              <div className="flex flex-wrap justify-end gap-2">
                {canReserve && plot.status === "available" && (
                  <Link
                    href={`/bookings/new?project=${plot.projectId}&plot=${plot.id}`}
                    className={buttonVariants({ variant: "gold", size: "sm" })}
                  >
                    Reserve
                  </Link>
                )}
                {canEdit && (
                  <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                    <Pencil className="h-4 w-4" /> Edit
                  </Button>
                )}
                {canEdit && manual && (
                  <Button size="sm" variant="outline" onClick={() => setBlocking(true)}>
                    {plot.status === "available" ? (
                      <Ban className="h-4 w-4" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {plot.status === "available" ? "Block" : "Unblock"}
                  </Button>
                )}
              </div>
            )
          }
        />
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailItem label="Project">
            {project ? `${project.name}${project.location ? ` — ${project.location}` : ""}` : "—"}
          </DetailItem>
          <DetailItem label="Plot No.">
            <span className="font-semibold">{plot.plotNo}</span>
          </DetailItem>
          <DetailItem label="Status">
            <PlotStatusBadge status={plot.status} />
          </DetailItem>
          <DetailItem label="Corner plot">{plot.isCorner ? "Yes" : "No"}</DetailItem>
          <DetailItem label="Size">{plot.size ?? "—"}</DetailItem>
          <DetailItem label="Area">{fmtNumber(plot.area)}</DetailItem>
          <DetailItem label="Rate">{fmtNumber(plot.rate)}</DetailItem>
          <DetailItem label="Premium Charges">{fmtNumber(plot.premium)}</DetailItem>
          <DetailItem label="Facing">{plot.facing ?? "—"}</DetailItem>
        </dl>
        {!manual && (
          <p className="text-muted mt-4 text-[13px]">
            This status is set by the booking workflow and cannot be changed by hand.
          </p>
        )}
      </Card>
      {emi && <PlotEmiSection emi={emi} />}
      <PlotFormDialog
        key={editing ? "edit" : "closed"}
        projectId={plot.projectId}
        editing={editing ? plot : null}
        onClose={() => setEditing(false)}
      />
      <BlockDialog
        key={blocking ? "block" : "none"}
        plot={blocking ? plot : null}
        onClose={() => setBlocking(false)}
      />
    </>
  );
}
