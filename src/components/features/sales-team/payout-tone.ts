import type { PayoutStatus } from "@/lib/sales-team";

/** Badge tone per payout stage (shared by the list and the detail). */
export const payoutTone = (s: PayoutStatus) =>
  s === "paid"
    ? "paid"
    : s === "rejected"
      ? "overdue"
      : s === "payable"
        ? "booked"
        : s === "generated"
          ? "pending"
          : "partial";
