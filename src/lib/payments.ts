/**
 * Payments & ledger shared definitions (Week 3 / 3A; FR-ACC-002, 007).
 * Money is NUMERIC(14,2) in the database. In the app it is only DISPLAYED (never added, rounded or compared as a float):
 * every calculation (ledger totals, "paid so far") is done by the database. There is no total price and no outstanding
 * balance anywhere (CD-2 unresolved).
 */
export const ACCOUNTS_PANELS = ["admin"] as const;

/** Largest amount NUMERIC(14,2) holds. */
export const MAX_PAYMENT_AMOUNT = 999_999_999_999.99;

/** At most 12 integer digits and 2 decimals, in plain decimal notation (no exponent, no sign). */
export const isValidMoneyText = (s: string) => /^\d{1,12}(\.\d{1,2})?$/.test(s);
/** Same rule for a JSON number (String() of a JS number is its shortest decimal form; exponents are rejected). */
export const isValidMoneyNumber = (n: number) =>
  Number.isFinite(n) && n > 0 && n <= MAX_PAYMENT_AMOUNT && isValidMoneyText(String(n));

export type PaymentView = {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  amount: number;
  paymentTypeLabel: string | null;
  paymentModeLabel: string | null;
  txnRef: string | null;
  paymentDate: string;
  /** How the money arrived: typed in by Accounts, or confirmed by the payment gateway (3E). */
  source: "manual" | "gateway";
  createdAt: string;
  /** Canonical receipt, if one exists (a payment recorded before receipts existed has none until it is issued). */
  receiptId: string | null;
  receiptNo: string | null;
  /** The EMI instalment this payment was applied to, if it was allocated to one (3C). */
  instalmentSeq: number | null;
  /** G8: set when a compensating reversal exists (the payment row itself is never changed). Visible to staff with the accounts "all" scope only. */
  reversedAt?: string | null;
  reversalReason?: string | null;
};

export type LedgerRow = {
  id: string;
  postedAt: string;
  entryType: string;
  debit: number;
  credit: number;
  bookingId: string;
  paymentId: string | null;
  paymentDate: string | null;
  paymentTypeLabel: string | null;
  paymentModeLabel: string | null;
  txnRef: string | null;
  projectName: string | null;
  plotNo: string | null;
  /** G6: cumulative (debit - credit) in time order; customer-account convention is a PLACEHOLDER (CD-19). */
  runningBalance?: number | null;
};
/** Human labels for the ledger entry types (payment / refund / reversal / late penalty). */
export const LEDGER_ENTRY_LABEL: Record<string, string> = {
  payment: "Payment",
  refund: "Refund",
  payment_reversal: "Payment reversal",
  penalty: "Late penalty",
};
export type LedgerTotals = { entryCount: number; totalDebit: number; totalCredit: number };
export type PaymentOption = { id: string; label: string };
export type BookingOption = {
  id: string;
  customerId: string;
  customerName: string | null;
  label: string;
};
export type BookingPaymentSummary = { paymentCount: number; totalPaid: number };

/** Today in India (Asia/Kolkata) as YYYY-MM-DD — the default payment date. */
export const todayIst = (now: Date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
