import { Badge, StatusBadge } from "@/components/ui";
import {
  EMI_COLOUR_LABEL,
  EMI_COLOUR_MEANING,
  EMI_NEEDS_RULE_LABEL,
  INSTALMENT_STATUS_LABEL,
  type EmiColour,
  type InstalmentStatus,
} from "@/lib/emi";
import { cn } from "@/lib/cn";

export const EMI_DOT_CLASS: Record<EmiColour, string> = {
  green: "bg-emi-green",
  orange: "bg-emi-orange",
  yellow: "bg-emi-yellow",
  red: "bg-emi-red",
};

/** SRS EMI-health indicator (FR-EMI-002 / 005): Green · Orange · Yellow · Red. A null colour is shown honestly as "Needs a rule" (CD-8). */
export function EmiColourBadge({ colour }: { colour: EmiColour | null }) {
  if (!colour)
    return (
      <Badge
        tone="neutral"
        title="Missed instalments are not consecutive; no colour rule is confirmed for this case yet."
      >
        {EMI_NEEDS_RULE_LABEL}
      </Badge>
    );
  return (
    <Badge tone={`emi-${colour}`} title={EMI_COLOUR_MEANING[colour]}>
      <span aria-hidden className={cn("h-2 w-2 rounded-full", EMI_DOT_CLASS[colour])} />
      {EMI_COLOUR_LABEL[colour]}
    </Badge>
  );
}

const TONE: Record<InstalmentStatus, "paid" | "partial" | "pending" | "overdue" | "blocked"> = {
  closed: "blocked",
  paid: "paid",
  partial: "partial",
  pending: "pending",
  overdue: "overdue",
};
/** Instalment status (Table 26 payment-status badges): Paid green · Partial amber · Pending blue · Missed red. */
export const InstalmentStatusBadge = ({ status }: { status: InstalmentStatus }) => (
  <StatusBadge tone={TONE[status]}>{INSTALMENT_STATUS_LABEL[status]}</StatusBadge>
);
