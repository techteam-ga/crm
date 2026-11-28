/**
 * Pure client-side rules for the finance forms (record payment, pay online, EMI schedule, Red decision, reverse payment, list filters).
 * Each mirrors the server's zod schema in ./schemas so the inline message and the server's 422 agree. No business number is invented here:
 * the limits are the ones the schemas already enforce.
 */
import { formatDay, formatRupees } from "./format";
import { isRealIsoDate, isValidMoneyInput } from "./validators";

export const AMOUNT_MESSAGE = "Enter an amount above 0 with at most 2 decimal places.";

/** Inline amount message (null when empty or valid). Same rule as isValidMoneyNumber on the server. */
export function amountError(raw: string): string | null {
  const s = raw.trim();
  if (s === "") return null;
  return isValidMoneyInput(s) && !s.endsWith(".") ? null : AMOUNT_MESSAGE;
}

/** Written reason for an irreversible action (reasonSchema: 3-500 characters after trimming). */
export const REASON_MIN = 3;
export const REASON_MAX = 500;
export function reasonError(raw: string, min = REASON_MIN, max = REASON_MAX): string | null {
  const n = raw.trim().length;
  if (n < min) return min <= 1 ? "Enter the reason." : `Give a reason of at least ${min} characters.`;
  if (n > max) return `At most ${max} characters.`;
  return null;
}

/** Red approval remark (emiRedDecisionSchema: required, at most 500 characters after trimming). */
export const REMARK_MAX = 500;
export function remarkError(raw: string): string | null {
  const n = raw.trim().length;
  if (n === 0) return "A remark is required.";
  if (n > REMARK_MAX) return `At most ${REMARK_MAX} characters.`;
  return null;
}

/** Date filter pair: "from" must be on or before "to" (either may be empty). */
export function dateRangeError(from: string, to: string): string | null {
  if (!from || !to) return null;
  return from <= to ? null : "The 'from' date must be on or before the 'to' date.";
}
/** min / max attributes that keep the two date inputs of a range consistent. */
export function dateRangeBounds(from: string, to: string): { fromMax?: string; toMin?: string } {
  return { fromMax: to || undefined, toMin: from || undefined };
}

/** Label of an open EMI instalment in the payment forms: number, due date, instalment amount and what it still needs. */
export function instalmentOptionLabel(i: {
  seq: number;
  dueDate: string;
  amount: number;
  remainingAmount: number;
}): string {
  return `No. ${i.seq} · due ${formatDay(i.dueDate)} · ${formatRupees(i.amount)} · ${formatRupees(i.remainingAmount)} remaining`;
}

/** One typed EMI schedule row: per-field messages (null = fine or still empty). Mirrors emiScheduleSchema. */
export function scheduleRowErrors(
  row: { dueDate: string; amount: string },
  previousDueDate: string | null,
): { dueDate: string | null; amount: string | null } {
  let dueDate: string | null = null;
  if (row.dueDate) {
    if (!isRealIsoDate(row.dueDate)) dueDate = "Use a real date like 2026-10-31.";
    else if (previousDueDate && row.dueDate <= previousDueDate)
      dueDate = "Must be after the previous due date.";
  }
  return { dueDate, amount: amountError(row.amount) };
}
/** Every row complete and valid. */
export function scheduleReady(rows: { dueDate: string; amount: string }[]): boolean {
  return (
    rows.length > 0 &&
    rows.every((r, i) => {
      const e = scheduleRowErrors(r, i > 0 ? rows[i - 1]!.dueDate : null);
      return !!r.dueDate && r.amount.trim() !== "" && !e.dueDate && !e.amount;
    })
  );
}
