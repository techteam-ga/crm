/**
 * Cancellation (Week 3 / 3D-A..C; FR-CAN-001/002/003, UC10; client P0 answers). A cancellation CASE is the immutable business snapshot of one
 * attempt: amount-paid basis, commission, GST, every government fee and other deduction, the calculated refund (or the hold), approval,
 * Cancel & Release and withdrawal. Only the Super Admin can open, approve, withdraw or execute (a hard rule, not a grantable permission).
 * Refund payments (3D-D; client decisions Q2 / Q3): once a case is COMPLETED its approved refund can be paid in parts by the Super Admin or by a role holding
 * the explicit action `cancellation.record_refund` (Accounts by default). The refund STATUS is derived (not_started / partially_paid / paid), never a case state.
 */
export const CASE_STATES = [
  "awaiting_approval",
  "on_hold",
  "approved",
  "completed",
  "withdrawn",
] as const;
export type CaseState = (typeof CASE_STATES)[number];
export const CASE_STATE_LABEL: Record<CaseState, string> = {
  awaiting_approval: "Awaiting approval",
  on_hold: "On hold",
  approved: "Approved",
  completed: "Completed",
  withdrawn: "Withdrawn",
};
export const CASE_STATE_MEANING: Record<CaseState, string> = {
  awaiting_approval:
    "Calculated and waiting for the Super Admin's approval. The booking and plot are unchanged.",
  on_hold:
    "The deductions are more than the amount paid, so no refund can be calculated. The booking and plot are unchanged; the only way forward is to withdraw this case and open a corrected one.",
  approved: "Approved. The booking and plot are unchanged until Cancel & Release is done.",
  completed: "Cancel & Release is done: the booking is cancelled and the plot is Available.",
  withdrawn: "Withdrawn. Nothing was cancelled.",
};
export const CASE_ORIGIN_LABEL = { manual: "Manual", emi_red: "From a Red EMI approval" } as const;

export type GovernmentFeeView = {
  id: string;
  amount: number;
  description: string;
  reference: string | null;
};
export type OtherDeductionView = { id: string; amount: number; reason: string };

/** Gateway activity for the booking that matters to Cancel & Release (informational; the database re-checks under lock). */
export type CaseGatewayInfo = {
  /** created / pending: BLOCKS Cancel & Release (interim conservative rule, Q9). */
  inFlight: number;
  /** needs_review: money may have been captured but is NOT recorded; BLOCKS Cancel & Release until reconciled, never resolved here (CD-17). */
  needsReview: number;
};

export type CaseView = {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string | null;
  projectName: string | null;
  plotId: string;
  plotNo: string | null;
  plotStatus: string | null;
  /** the booking's CURRENT status (the status at opening is bookingStatusAtOpen). */
  bookingStatus: string | null;
  bookingStatusAtOpen: "reserved" | "booked";
  origin: "manual" | "emi_red";
  redApprovalId: string | null;
  state: CaseState;
  reason: string;
  paidManual: number;
  paidGateway: number;
  paidTotal: number;
  paidCount: number;
  commissionAmount: number;
  commissionReason: string | null;
  gstApplicable: boolean;
  gstRate: number | null;
  gstBaseAmount: number | null;
  gstAmount: number;
  governmentFees: GovernmentFeeView[];
  otherDeductions: OtherDeductionView[];
  totalDeductions: number;
  /** null when on hold (never negative, never clamped). */
  refundAmount: number | null;
  shortfallAmount: number | null;
  initiatedByName: string | null;
  initiatedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  approvalRemark: string | null;
  executedByName: string | null;
  executedAt: string | null;
  withdrawnByName: string | null;
  withdrawnAt: string | null;
  withdrawnReason: string | null;
};

export type CaseListItem = Pick<
  CaseView,
  | "id"
  | "bookingId"
  | "customerName"
  | "projectName"
  | "plotNo"
  | "state"
  | "bookingStatusAtOpen"
  | "origin"
  | "paidTotal"
  | "totalDeductions"
  | "refundAmount"
  | "shortfallAmount"
  | "initiatedAt"
> & {
  customerId: string;
  projectId: string | null;
  executedAt: string | null;
  /** Derived refund summary (cancellation_refund_summary view); null unless the case is COMPLETED. */
  refundStatus: RefundStatus | null;
  refundedAmount: number | null;
  remainingAmount: number | null;
  lastRefundOn: string | null;
};

/** What the "Open cancellation" form needs about the booking (display only; the database re-reads the amount paid). */
export type CancellationBookingContext = {
  bookingId: string;
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  status: string;
  /** Sum of the posted payments (display only). */
  amountPaid: number;
  paymentCount: number;
  openCaseId: string | null;
  /** APPROVED Red approvals for this booking that do not already back a live/completed case. */
  redApprovals: { id: string; decidedAt: string | null; remark: string | null }[];
  gateway: CaseGatewayInfo;
};

/** Derived from the approved refund and the recorded parts (database view); NOT a cancellation state. */
export const REFUND_STATUSES = ["not_started", "partially_paid", "paid"] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  not_started: "Not started",
  partially_paid: "Partially paid",
  paid: "Paid",
};
/** The special action that lets a non-Super-Admin role record refund parts (Q2). Granted to Accounts by default. */
export const RECORD_REFUND_ACTION = "cancellation.record_refund";

export type RefundPaymentView = {
  id: string;
  amount: number;
  paidOn: string;
  reference: string | null;
  recordedByName: string | null;
  recordedAt: string;
};
/** Present only for a COMPLETED case. Approved refund 0.00 is already satisfied (status "paid", remaining 0, no payment row). */
export type RefundView = {
  approved: number;
  refunded: number;
  remaining: number;
  status: RefundStatus;
  count: number;
  payments: RefundPaymentView[];
};
