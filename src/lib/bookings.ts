/**
 * Booking / reservation shared definitions (FR-BKG-001..004, 006, 007). ONE module for UI, zod schemas and services.
 * Plot Reserved / Booked / Available changes happen ONLY inside the database functions rpc_reserve_plot,
 * rpc_confirm_booking and rpc_release_reservation (never through the plot edit endpoint).
 */
export const BOOKING_STATUSES = ["reserved", "booked", "released", "cancelled", "completed"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** What a user sees: an unreleased reservation past its reserved_until is "Expired" (derived, never stored). */
export type BookingDisplayStatus =
  | "reserved"
  | "expired"
  | "booked"
  | "released"
  | "cancelled"
  | "completed";
export const BOOKING_DISPLAY_LABEL: Record<BookingDisplayStatus, string> = {
  reserved: "Reserved",
  expired: "Expired",
  booked: "Booked",
  released: "Released",
  cancelled: "Cancelled",
  completed: "Completed",
};
export const BOOKING_FILTER_STATUSES = [
  "reserved",
  "expired",
  "booked",
  "released",
  "cancelled",
  "completed",
] as const;

/** FR-BKG-004: two payment plans. Only the CHOICE is recorded now; schedules arrive with EMI (Week 3). */
export const PAYMENT_PLANS = ["emi", "full"] as const;
export type PaymentPlan = (typeof PAYMENT_PLANS)[number];
export const PAYMENT_PLAN_LABEL: Record<PaymentPlan, string> = { emi: "EMI", full: "Full Payment" };

/** Menu/page access: Admin, Advisor ("My Bookings") and Investor (only if the Super Admin grants it) — SRS Table 9/12. */
export const BOOKING_PANELS = ["admin", "advisor", "investor"] as const;

export const displayStatusOf = (
  status: BookingStatus,
  reservedUntil: string,
  now: Date = new Date(),
): BookingDisplayStatus =>
  status === "reserved" && new Date(reservedUntil).getTime() <= now.getTime() ? "expired" : status;

export type BookingView = {
  id: string;
  status: BookingStatus;
  displayStatus: BookingDisplayStatus;
  plotId: string;
  plotNo: string;
  plotStatus: string | null;
  projectId: string | null;
  projectName: string | null;
  /** null when the viewer's customer permission does not let them see this customer (fails closed). */
  customerId: string;
  customerName: string | null;
  /** The SELLING associate (null = company sale, or an associate outside the viewer's scope). */
  associateId: string | null;
  associateName: string | null;
  associateCode: string | null;
  rate: number | null;
  discount: number | null;
  paymentPlan: PaymentPlan | null;
  reservedAt: string;
  reservedUntil: string;
  bookedAt: string | null;
  releasedAt: string | null;
  /** Set only by Cancel & Release (3D-C). */
  cancelledAt: string | null;
  /** Set by Mark Registration Complete (G10). */
  completedAt?: string | null;
};
