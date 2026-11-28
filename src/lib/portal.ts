import { z } from "zod";
import type { BookingView } from "@/lib/bookings";
import type { EmiAmountsView, EmiColour, InstalmentView } from "@/lib/emi";
import { isValidMoneyNumber } from "@/lib/payments";

/**
 * Customer portal and Advisor own-scope finance (Finance BRD alignment, Phase 4 / G12 + G13; BRD FR-CPT-001..004, §8.2, §8.3, §14 /me/*).
 * Everything here is DISPLAY vocabulary for what the database already derives (EMI colour, instalment status, paid amounts). The customer is never
 * named by the client: the server derives it from the login link (customers.user_id = the signed-in user).
 * PLACEHOLDER (CD-21, client to confirm): an Advisor's "own" finance = bookings attributed to him as the SELLING associate.
 */
export const CUSTOMER_PORTAL_PANELS = ["customer"] as const;
export const ADVISOR_PANELS = ["advisor"] as const;
/** Pages under /my/* that are shared by the Customer and the Advisor panels (each renders its own view). */
export const MY_PANELS = ["customer", "advisor"] as const;

export type PortalBooking = BookingView & {
  paymentCount: number;
  totalPaid: number;
  /** Present when the booking has an EMI schedule. */
  emi: { colour: EmiColour | null; missedTotal: number; nextDueDate: string | null } | null;
};

/** One month of the plan: the customer's payment status against each month (FR-CPT-002). */
export type PortalEmiBooking = {
  bookingId: string;
  projectName: string | null;
  plotNo: string | null;
  colour: EmiColour | null;
  missedTotal: number;
  amounts: EmiAmountsView | null;
  instalments: InstalmentView[];
};

export type PortalDue = {
  bookingId: string;
  instalmentId: string;
  seq: number;
  dueDate: string;
  remainingAmount: number;
  projectName: string | null;
  plotNo: string | null;
  overdue: boolean;
};

export type PortalSummary = {
  customerName: string;
  bookingCount: number;
  plots: { bookingId: string; projectName: string | null; plotNo: string | null }[];
  nextDue: PortalDue | null;
  /** The worst current EMI colour across the customer's EMI bookings (red > yellow > orange > green); `null` = no EMI plan, or "needs a rule". */
  colour: EmiColour | null;
  hasEmi: boolean;
  needsRule: boolean;
  lastReceipt: { id: string; receiptNo: string; amount: number; issuedAt: string } | null;
};

export type PayOption = { id: string; label: string };
export type PayBookingOption = {
  id: string;
  label: string;
  instalments: { id: string; seq: number; dueDate: string; remainingAmount: number }[];
};

const COLOUR_RANK: Record<EmiColour, number> = { green: 0, orange: 1, yellow: 2, red: 3 };
/** Worst colour across bookings; a `null` colour (needs a rule) is reported separately, never silently ranked. */
export function worstColour(colours: (EmiColour | null)[]): {
  colour: EmiColour | null;
  needsRule: boolean;
} {
  let worst: EmiColour | null = null;
  let needsRule = false;
  for (const c of colours) {
    if (c === null) needsRule = true;
    else if (worst === null || COLOUR_RANK[c] > COLOUR_RANK[worst]) worst = c;
  }
  return { colour: worst, needsRule };
}

/** Earliest unpaid instalment (by due date) across bookings: the "next EMI due" widget. `today` is an IST YYYY-MM-DD. */
export function pickNextDue(
  rows: (InstalmentView & { projectName: string | null; plotNo: string | null })[],
  today: string,
): PortalDue | null {
  const open = rows
    .filter((r) => r.remainingAmount > 0 && !r.isClosed)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.seq - b.seq);
  const r = open[0];
  if (!r) return null;
  return {
    bookingId: r.bookingId,
    instalmentId: r.id,
    seq: r.seq,
    dueDate: r.dueDate,
    remainingAmount: r.remainingAmount,
    projectName: r.projectName,
    plotNo: r.plotNo,
    overdue: r.dueDate < today,
  };
}

/** Pay Now request. The customer id is NOT part of it: the server derives it from the login. */
export const ownOrderSchema = z.object({
  bookingId: z.uuid("Select a booking."),
  amount: z
    .number("Enter the amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  paymentTypeId: z.uuid("Select a payment type."),
  paymentModeId: z.uuid("Select a payment mode."),
  instalmentId: z.uuid().nullable().optional(),
  idempotencyKey: z.uuid(),
});

/** FAKE gateway driver for the customer checkout (development only; the route 404s unless the fake adapter is active). */
export const ownCheckoutSchema = z.object({
  orderId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid reference."),
  scenario: z.enum(["pay", "authorize", "fail"]),
});

export const portalPageSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
