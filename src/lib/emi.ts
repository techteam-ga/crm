/**
 * EMI mechanics (Week 3 / 3C; FR-EMI-001, 002, 004–007). Everything here is DISPLAY vocabulary for facts the database derives:
 * instalment status and the SRS colours are computed from due date, amount due and amount paid — nobody types them.
 * Not decided (and therefore not modelled): price / outstanding balance (CD-2), schedule generation (CD-6), reset rules (CD-8),
 * penalty (CD-9), notifications (CD-20).
 */
export const EMI_PANELS = ["admin"] as const;

/** SRS FR-EMI-002: Green (on time) → Orange (1st missed) → Yellow (2nd missed) → Red (3 consecutive missed). */
export const EMI_COLOURS = ["green", "orange", "yellow", "red"] as const;
export type EmiColour = (typeof EMI_COLOURS)[number];
export const EMI_COLOUR_LABEL: Record<EmiColour, string> = {
  green: "Green",
  orange: "Orange",
  yellow: "Yellow",
  red: "Red",
};
export const EMI_COLOUR_MEANING: Record<EmiColour, string> = {
  green: "No instalment missed",
  orange: "1st EMI missed",
  yellow: "2nd EMI missed",
  red: "3 consecutive EMIs missed",
};
/** NULL colour: missed instalments exist but are not one run ending at the latest past-due instalment — the SRS gives no rule (CD-8). */
export const EMI_NEEDS_RULE_LABEL = "Needs a rule";

/** "closed" = the booking was cancelled and this instalment was not fully paid (a fully paid one stays "paid": history is never rewritten). */
export type InstalmentStatus = "pending" | "partial" | "paid" | "overdue" | "closed";
export const INSTALMENT_STATUS_LABEL: Record<InstalmentStatus, string> = {
  pending: "Pending",
  partial: "Partial",
  paid: "Paid",
  overdue: "Missed",
  closed: "Closed",
};

export type InstalmentView = {
  id: string;
  bookingId: string;
  customerId: string;
  seq: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  status: InstalmentStatus;
  isMissed: boolean;
  paidOnTime: boolean | null;
  /** The booking of this instalment is cancelled (history only). */
  isClosed: boolean;
};

export type EmiHealthView = {
  bookingId: string;
  customerId: string;
  instalmentCount: number;
  missedTotal: number;
  missedRun: number;
  colour: EmiColour | null;
};

/**
 * Schedule-derived AMOUNTS per booking (3F-B). Exact facts about the explicit schedule and the explicit allocations; NOT an "outstanding
 * balance" (undefined, CD-2): no price, no penalty (CD-9), no interest. Definitions (database view `booking_emi_amounts`):
 *  scheduledTotal = sum of instalment amounts · paidAmount = sum of allocations to those instalments (unallocated payments are not netted)
 *  unpaidAmount = scheduledTotal - paidAmount · overdueAmount = unpaid part of instalments the 3C model calls missed (due date passed in IST,
 *  not fully paid; due TODAY is not overdue) · overdueCount = how many · nextDueDate = earliest due date today-or-later among not-fully-paid
 *  instalments (null if none).
 */
export type EmiAmountsView = {
  bookingId: string;
  instalmentCount: number;
  scheduledTotal: number;
  paidAmount: number;
  unpaidAmount: number;
  overdueAmount: number;
  overdueCount: number;
  nextDueDate: string | null;
  /** The booking is cancelled: the figures are history, not active obligations. */
  isClosed: boolean;
};

export type EmiListItem = EmiHealthView & {
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  amounts: EmiAmountsView | null;
};

export type RedApprovalView = {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  requestedAt: string;
  requestedForDate: string;
  decision: "pending" | "approved" | "rejected";
  decidedAt: string | null;
  remark: string | null;
  /** The booking's CURRENT status: a pending request on a cancelled booking is shown as superseded (derived, never stored). */
  bookingStatus: string | null;
  /** The live or completed cancellation case that backs this approval, if any (3D). */
  caseId: string | null;
  caseState: string | null;
};

export type ScheduleBookingOption = { id: string; customerId: string; label: string };
export const MAX_INSTALMENTS = 360;

/**
 * Plot-level EMI indicator (FR-EMI-005): the EXISTING health colour and schedule-derived amounts of the plot's ACTIVE booked EMI booking, shown beside the
 * plot status as a SECONDARY, display-only indicator. It is never a plot status (a Red EMI plot is still Booked) and it creates nothing: no EMI rule, no
 * balance, no penalty, no mutation. Absent unless the plot has an active booked EMI-plan booking with a schedule that the viewer may see; a cancelled
 * booking has none (the database views already exclude it).
 */
export type PlotEmiIndicator = {
  bookingId: string;
  colour: EmiColour | null;
  missedTotal: number;
  overdueAmount: number;
  overdueCount: number;
  nextDueDate: string | null;
  /** Straight from the existing view: nothing left unpaid on the schedule. */
  fullyPaid: boolean;
};

/** Pure join of three database result sets (no calculation): plot -> its booked EMI booking -> existing health + amounts. */
export function combinePlotEmi(
  bookings: { id: string; plotId: string }[],
  health: EmiHealthView[],
  amounts: EmiAmountsView[],
): Record<string, PlotEmiIndicator> {
  const h = new Map(health.map((x) => [x.bookingId, x]));
  const a = new Map(amounts.map((x) => [x.bookingId, x]));
  const out: Record<string, PlotEmiIndicator> = {};
  for (const b of bookings) {
    const hv = h.get(b.id);
    const av = a.get(b.id);
    if (!hv || !av || av.isClosed || out[b.plotId]) continue;
    out[b.plotId] = {
      bookingId: b.id,
      colour: hv.colour,
      missedTotal: hv.missedTotal,
      overdueAmount: av.overdueAmount,
      overdueCount: av.overdueCount,
      nextDueDate: av.nextDueDate,
      fullyPaid: av.unpaidAmount === 0,
    };
  }
  return out;
}
