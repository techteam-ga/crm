import { StatusBadge } from "@/components/ui";
import { CASE_STATE_LABEL, type CaseState } from "@/lib/cancellations";

const TONE = {
  awaiting_approval: "pending",
  on_hold: "partial",
  approved: "primary",
  completed: "paid",
  withdrawn: "blocked",
} as const;

/** One chip for every cancellation screen. "On hold" is a manual-review state, not a refund status. */
export const CaseStateBadge = ({ state }: { state: CaseState }) => (
  <StatusBadge tone={TONE[state]}>{CASE_STATE_LABEL[state]}</StatusBadge>
);
