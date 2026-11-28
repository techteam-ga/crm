import { Badge, StatusBadge } from "@/components/ui";
import {
  APPROVAL_LABEL,
  ASSOCIATE_STATUS_LABEL,
  type ApprovalStatus,
  type AssociateStatus,
  type RankRef,
} from "@/lib/associates";

/** Active / Inactive chip. Neutral styling for inactive (it is not a plot or payment status). */
export function AssociateStatusBadge({
  status,
  approval = "approved",
}: {
  status: AssociateStatus;
  approval?: ApprovalStatus;
}) {
  if (approval !== "approved")
    return (
      <StatusBadge tone={approval === "pending" ? "pending" : "neutral"}>
        {APPROVAL_LABEL[approval]}
      </StatusBadge>
    );
  return (
    <StatusBadge tone={status === "active" ? "paid" : "neutral"}>
      {ASSOCIATE_STATUS_LABEL[status]}
    </StatusBadge>
  );
}

/** Rank chip: code with the full name as its accessible title. A rank is a business rank, never a permission. */
export function RankBadge({ rank }: { rank: RankRef | null }) {
  if (!rank) return <span className="text-muted">—</span>;
  return (
    <Badge tone="primary" title={rank.name}>
      {rank.code}
      <span className="sr-only"> ({rank.name})</span>
    </Badge>
  );
}
