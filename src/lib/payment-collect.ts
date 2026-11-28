import type { OutstandingRow } from "./outstanding";

/**
 * Payment Collect (Payments › Payment Collect sub-tab). One row per BOOKED booking with what is billed, collected and still remaining, all read
 * from the database view `booking_outstanding` (PLACEHOLDER price basis, CD-2) — nothing is calculated here except the status label and the
 * collection percentage. The share link points the customer to the portal Pay Now page for that booking.
 */
export const COLLECT_STATUSES = ["overdue", "unpaid", "partial", "paid", "price_not_set"] as const;
export type CollectStatus = (typeof COLLECT_STATUSES)[number];
export const COLLECT_STATUS_LABEL: Record<CollectStatus, string> = {
  overdue: "Overdue",
  unpaid: "Not paid",
  partial: "Partially paid",
  paid: "Fully paid",
  price_not_set: "Price not set",
};

export type CollectRow = OutstandingRow & {
  status: CollectStatus;
  customerPhone: string | null;
  customerEmail: string | null;
};

export type CollectSummary = {
  bookings: number;
  billed: number;
  collected: number;
  remaining: number;
  overdue: number;
  overdueBookings: number;
  /** collected / billed over bookings whose price is known, 0-100 with 1 decimal; null when nothing is billed */
  collectionPct: number | null;
  byStatus: Record<CollectStatus, number>;
  capped: boolean;
};

export type CollectFilters = {
  q?: string;
  project?: string;
  status?: CollectStatus;
};

/** Status of one booking's collection. Order matters: an unknown price wins, then overdue, then settled, then nothing paid. */
export function collectStatusOf(r: Pick<OutstandingRow, "totalPrice" | "totalPaid" | "outstanding" | "isOverdue">): CollectStatus {
  if (r.totalPrice === null) return "price_not_set";
  if (r.isOverdue) return "overdue";
  if ((r.outstanding ?? 0) <= 0) return "paid";
  if (r.totalPaid <= 0) return "unpaid";
  return "partial";
}

/** Totals in integer paise (no float drift). */
export function summarize(rows: CollectRow[], capped = false): CollectSummary {
  const p = (n: number | null | undefined) => Math.round(Number(n ?? 0) * 100);
  const priced = rows.filter((r) => r.totalPrice !== null);
  const billed = priced.reduce((a, r) => a + p(r.totalPrice) + p(r.penaltyTotal), 0);
  const collected = rows.reduce((a, r) => a + p(r.totalPaid), 0);
  const collectedPriced = priced.reduce((a, r) => a + p(r.totalPaid), 0);
  const remaining = priced.reduce((a, r) => a + Math.max(p(r.outstanding), 0), 0);
  const overdue = rows.reduce((a, r) => a + p(r.overdueAmount), 0);
  const byStatus = Object.fromEntries(COLLECT_STATUSES.map((s) => [s, 0])) as Record<CollectStatus, number>;
  for (const r of rows) byStatus[r.status] += 1;
  return {
    bookings: rows.length,
    billed: billed / 100,
    collected: collected / 100,
    remaining: remaining / 100,
    overdue: overdue / 100,
    overdueBookings: byStatus.overdue,
    collectionPct: billed > 0 ? Math.round((collectedPriced / billed) * 1000) / 10 : null,
    byStatus,
    capped,
  };
}

/** Customer-facing share message for one booking's dues. */
export function collectShareMessage(r: Pick<CollectRow, "customerName" | "projectName" | "plotNo" | "outstanding" | "overdueAmount">, rupees: (n: number) => string) {
  const due = r.overdueAmount > 0 ? r.overdueAmount : (r.outstanding ?? 0);
  const plot = [r.projectName, r.plotNo ? `Plot ${r.plotNo}` : null].filter(Boolean).join(" · ");
  return `Dear ${r.customerName ?? "Customer"}, ${r.overdueAmount > 0 ? "an overdue amount" : "an amount"} of ${rupees(due)} is due for ${plot || "your booking"}. Please pay securely at:`;
}
