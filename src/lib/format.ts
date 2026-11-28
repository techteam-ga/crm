/** Display formatting (times in Asia/Kolkata, Indian digit grouping — CLAUDE.md conventions). */
export const formatInt = (n: number) => new Intl.NumberFormat("en-IN").format(n);

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));

/** Rupees with Indian grouping and two decimals (₹1,00,000.00). DISPLAY ONLY — never use the result in arithmetic. */
export const formatRupees = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);

/** A calendar date (YYYY-MM-DD, as stored) shown as "05 Oct 2026" without any timezone shifting. */
export const formatDay = (ymd: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${ymd}T00:00:00Z`));
