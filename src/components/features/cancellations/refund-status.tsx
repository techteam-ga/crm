import { StatusBadge } from "@/components/ui";
import { REFUND_STATUS_LABEL, type RefundStatus } from "@/lib/cancellations";

const TONE = { not_started: "pending", partially_paid: "partial", paid: "paid" } as const;

/** Derived refund status chip (approved / refunded / remaining come from the database view; this is NOT a case state). */
export const RefundStatusBadge = ({ status }: { status: RefundStatus }) => (
  <StatusBadge tone={TONE[status]}>{REFUND_STATUS_LABEL[status]}</StatusBadge>
);
