/**
 * Money receipts (Week 3 / 3B; FR-ACC-003, SEC-05, SEC-13). A receipt is an IMMUTABLE record with a snapshot of the SRS Fig. 6
 * linkage fields; the PDF is rendered from that snapshot only. The receipt NUMBER FORMAT is an open client decision (CD-5):
 * the one in use is a DEV PLACEHOLDER and every receipt records the scheme that produced its number.
 */
export const RECEIPT_PDF_TTL_SECONDS = 60;

/** The Fig. 6 / Fig. 10 fields. `associate` is null until the associate module exists (Week 4). Amount is exact decimal TEXT. */
export type ReceiptSnapshot = {
  schema_version: number;
  payment_id: string;
  booking_id?: string;
  customer_id?: string;
  project: string | null;
  plot_no: string | null;
  customer: string | null;
  associate: string | null;
  payment_type: string | null;
  payment_mode: string | null;
  amount: string;
  txn_ref: string | null;
  payment_date: string;
  collected_by: string | null;
  collected_by_user_id?: string | null;
  // ---- schema_version 2 (receipt layout v2, migration 20270502100000). Absent on v1 snapshots; amounts are exact decimal TEXT. ----
  /** 'booking' = first payment of the booking (BOOKING AMOUNT RECEIPT); 'money' = any later payment (MONEY RECEIPT). */
  receipt_kind?: "booking" | "money";
  customer_phone?: string | null;
  payment_type_code?: string | null;
  payment_mode_code?: string | null;
  /** Booking total price at issue time (PLACEHOLDER basis, CD-2); null when it cannot be derived. */
  total_price?: string | null;
  /** Earlier, non-reversed payments of the booking at issue time. */
  paid_before?: string | null;
  paid_to_date?: string | null;
  outstanding?: string | null;
  /** Instalment number / instalment count when the payment was applied to an EMI instalment. */
  emi_seq?: number | null;
  emi_count?: number | null;
};

export type ReceiptView = {
  id: string;
  paymentId: string;
  bookingId: string;
  customerId: string;
  amount: number;
  receiptNo: string;
  numberingScheme: string;
  /** 'payment' = issued with the payment; 'backfill' = issued afterwards for a payment recorded before receipts existed. */
  origin: "payment" | "backfill";
  issuedAt: string;
  snapshot: ReceiptSnapshot;
  hasDocument: boolean;
  /** G8: the payment of this receipt was reversed (the receipt itself is never changed; this is a marker). */
  reversed?: boolean;
};

/** True while the numbering scheme is the DEV placeholder (CD-5 unresolved). */
export const isPlaceholderScheme = (scheme: string) => scheme.startsWith("dev-placeholder");

/** Indian digit grouping for an exact decimal string ("1234567.5" -> "12,34,567.50"). Pure string work: no floats. */
export function formatInrText(amount: string): string {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (!m) return amount;
  const int = m[1];
  const dec = (m[2] ?? "").padEnd(2, "0");
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
  return `${grouped}.${dec}`;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

/** Words for a whole number in the Indian system (thousand / lakh / crore). n is an exact integer below 2^53. */
function intWords(n: number): string {
  if (n === 0) return "";
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`;
  const parts: [number, string][] = [
    [10_000_000, "Crore"],
    [100_000, "Lakh"],
    [1_000, "Thousand"],
    [100, "Hundred"],
  ];
  for (const [unit, name] of parts)
    if (n >= unit)
      return [intWords(Math.floor(n / unit)), name, intWords(n % unit)].filter(Boolean).join(" ");
  return "";
}

/**
 * Amount in words for a receipt, Indian system: "101000.00" -> "Rupees One Lakh One Thousand Only";
 * "1234567.50" -> "Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven and Fifty Paise Only".
 * Pure string / integer work on the exact decimal text (no floats). Unparseable input returns "".
 */
export function amountInWordsInr(amount: string): string {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m || m[1].length > 15) return "";
  const rupees = Number(m[1]);
  const paise = Number((m[2] ?? "").padEnd(2, "0"));
  const r = intWords(rupees);
  const p = intWords(paise);
  if (!r && !p) return "Rupees Zero Only";
  if (!r) return `${p} Paise Only`;
  return `Rupees ${r}${p ? ` and ${p} Paise` : ""} Only`;
}

/**
 * Readable customer reference for printed receipts. PLACEHOLDER: there is no customer code column, so it is derived from the
 * customer's id ("CUST-" + first 8 hex characters). Returns null without an id.
 */
export const customerRef = (customerId: string | null | undefined) =>
  customerId && /^[0-9a-f]{8}/i.test(customerId)
    ? `CUST-${customerId.slice(0, 8).toUpperCase()}`
    : null;

/** File name for a download: receipt numbers may contain characters that are unsafe in a file name. */
export const receiptFilename = (receiptNo: string) =>
  `Receipt-${receiptNo.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "receipt"}.pdf`;
