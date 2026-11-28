import Link from "next/link";
import { Card, CardHeader, DetailItem } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  EMI_COLOUR_LABEL,
  EMI_COLOUR_MEANING,
  EMI_NEEDS_RULE_LABEL,
  type PlotEmiIndicator,
} from "@/lib/emi";
import { formatDay, formatRupees } from "@/lib/format";
import { EmiColourBadge, EMI_DOT_CLASS } from "../emi/emi-status";

/** Accessible text for a tile / badge: the colour word, or "needs a rule" (CD-8) when the SRS defines none. Never classified silently. */
export const emiAriaLabel = (e: PlotEmiIndicator) =>
  `EMI ${e.colour ? EMI_COLOUR_LABEL[e.colour] : EMI_NEEDS_RULE_LABEL.toLowerCase()}`;

/**
 * Compact dot for a plot tile (FR-EMI-005). SECONDARY to the plot status: it never replaces the status colour or label, and "Red EMI" is not a plot status.
 * A missing colour (CD-8) is an empty ring, not a guessed colour.
 */
export function EmiTileDot({ emi }: { emi: PlotEmiIndicator }) {
  return (
    <span
      aria-hidden
      data-testid="emi-tile-dot"
      data-emi={emi.colour ?? "review"}
      title={
        emi.colour
          ? `EMI ${EMI_COLOUR_LABEL[emi.colour]}: ${EMI_COLOUR_MEANING[emi.colour]}`
          : `EMI: ${EMI_NEEDS_RULE_LABEL}`
      }
      className={cn(
        "absolute top-1 left-1 h-2.5 w-2.5 rounded-full ring-1 ring-white",
        emi.colour ? EMI_DOT_CLASS[emi.colour] : "bg-card border-muted border",
      )}
    />
  );
}

/**
 * Plot Details > EMI health (FR-EMI-005). Shows ONLY facts the existing authoritative views already provide: the colour, the overdue amount and count and
 * the next due date. No outstanding balance, no price, no penalty, no interest (all still blocked). It is display-only and separate from the plot status.
 */
export function PlotEmiSection({
  emi,
  compact = false,
}: {
  emi: PlotEmiIndicator;
  compact?: boolean;
}) {
  const body = (
    <>
      <dl
        className={cn(
          "grid gap-x-8 gap-y-4",
          compact ? "grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-4",
        )}
      >
        <DetailItem label="EMI health">
          <span data-testid="plot-emi-colour">
            <EmiColourBadge colour={emi.colour} />
          </span>
        </DetailItem>
        <DetailItem label="Overdue amount">
          <span data-testid="plot-emi-overdue-amount" className="tabular-nums">
            {formatRupees(emi.overdueAmount)}
          </span>
        </DetailItem>
        <DetailItem label="Overdue instalments">
          <span data-testid="plot-emi-overdue-count">{emi.overdueCount}</span>
        </DetailItem>
        <DetailItem label="Next due date">
          <span data-testid="plot-emi-next-due">
            {emi.nextDueDate ? formatDay(emi.nextDueDate) : "—"}
          </span>
        </DetailItem>
      </dl>
      {emi.fullyPaid && (
        <p className="text-muted mt-3 text-[13px]" data-testid="plot-emi-paid">
          All scheduled instalments are paid.
        </p>
      )}
    </>
  );
  if (compact)
    return (
      <div className="mt-4 border-t pt-4" data-testid="plot-emi">
        {body}
      </div>
    );
  return (
    <Card data-testid="plot-emi">
      <CardHeader
        title="EMI health"
        description="Shown beside the plot status; it does not change it."
        action={
          <Link
            href={`/bookings/${emi.bookingId}`}
            className="text-primary text-[14px] font-medium hover:underline"
          >
            View EMI schedule
          </Link>
        }
      />
      {body}
    </Card>
  );
}
