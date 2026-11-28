import { StatusBadge } from "@/components/ui";
import { GATEWAY_STATUS_LABEL, type GatewayStatus } from "@/lib/gateway";

const TONE = {
  created: "neutral",
  pending: "pending",
  success: "paid",
  failed: "overdue",
  needs_review: "partial",
} as const;

/** Status chip for a gateway transaction. "Needs review" is a technical reconciliation state, not a client-defined financial status. */
export function GatewayStatusBadge({ status }: { status: GatewayStatus }) {
  return <StatusBadge tone={TONE[status]}>{GATEWAY_STATUS_LABEL[status]}</StatusBadge>;
}
