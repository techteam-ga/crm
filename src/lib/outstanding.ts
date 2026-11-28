/**
 * Outstanding & Overdue (Finance Phase 2 / G6; FR-ACC-001, FR-ACC-008, BRD P16). Money is NUMERIC(14,2) in the database and only DISPLAYED here: the total price,
 * paid, penalty and outstanding amounts are all derived by the database view `booking_outstanding` (PLACEHOLDER price basis, CD-2). Nothing is computed in the app.
 */
export const OUTSTANDING_PANELS = ["admin"] as const;

export type OutstandingRow = {
  bookingId: string;
  customerId: string | null;
  customerName: string | null;
  projectId: string | null;
  projectName: string | null;
  plotNo: string | null;
  paymentPlan: "emi" | "full" | null;
  /** null = the price cannot be derived (no plot area / rate): shown as "Price not set". */
  totalPrice: number | null;
  totalPaid: number;
  penaltyTotal: number;
  outstanding: number | null;
  nextDueDate: string | null;
  isOverdue: boolean;
  overdueAmount: number;
};

export type OutstandingTotals = {
  bookings: number;
  outstanding: number;
  overdueBookings: number;
  overdueAmount: number;
  /** bookings whose price is unknown: not counted in the outstanding total */
  priceNotSet: number;
  capped: boolean;
};

export type OutstandingFilters = {
  project?: string;
  q?: string;
  /** due-date range (next due date) */
  from?: string;
  to?: string;
  state?: "overdue" | "outstanding" | "all";
};
