/**
 * Client-side rules for the cancellation forms (Open Cancellation, Approve / Withdraw, Record refund payment). Every rule and message mirrors the
 * server's zod schemas in ./schemas (cancellationOpenSchema, cancellationApproveSchema, cancellationWithdrawSchema, refundPaymentSchema); the server
 * stays the authority and re-checks everything. No business value is invented here: limits are the schema limits.
 */
import { isValidMoneyText } from "./payments";
import { isNotFuture, isRealIsoDate, MAX_MONEY, sanitizeMoney } from "./validators";

export const CANCEL_LIMITS = {
  reason: 1000,
  commissionReason: 500,
  feeDescription: 300,
  otherReason: 300,
  approveRemark: 500,
  withdrawReason: 500,
  rows: 50,
} as const;

export const CANCEL_MSG = {
  reason: "Give the reason for the cancellation.",
  moneyZeroOk: "Enter 0 or an amount with at most 2 decimal places.",
  moneyPositive: "Enter an amount above 0 with at most 2 decimal places.",
  commissionReason: "Give the reason for the commission deduction.",
  gstRate: "A rate between 0 and 100 with at most 4 decimals.",
  feeDescription: "Describe the government fee.",
  otherReason: "Give the reason for the deduction.",
  withdrawReason: "Give the reason for withdrawing the case.",
  refundAboveRemaining: "The amount cannot be more than the remaining refund.",
  date: "Use a real date like 2026-10-31.",
  futureDate: "The date cannot be in the future.",
} as const;

/** Live sanitiser for money inputs (digits + one dot, 12 integer digits, 2 decimals). */
export const sanitizeAmount = (raw: string) => sanitizeMoney(raw);
/** Live sanitiser for the GST rate note (digits + one dot, 3 integer digits, 4 decimals). */
export const sanitizeRate = (raw: string) => sanitizeMoney(raw, { maxIntDigits: 3, maxDecimals: 4 });

/** `null` when valid. Same check as the server (at most 2 decimals, not above NUMERIC(14,2)); zero allowed only with `allowZero`. */
export function moneyError(raw: string, allowZero: boolean): string | null {
  const s = raw.trim();
  const msg = allowZero ? CANCEL_MSG.moneyZeroOk : CANCEL_MSG.moneyPositive;
  if (!isValidMoneyText(s)) return msg;
  const n = Number(s);
  if (!Number.isFinite(n) || n > MAX_MONEY) return msg;
  return (allowZero ? n >= 0 : n > 0) ? null : msg;
}

export function rateError(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null; // optional note
  return /^\d{1,3}(\.\d{1,4})?$/.test(s) && Number(s) <= 100 ? null : CANCEL_MSG.gstRate;
}

const BANK_REF_RE = /^[A-Za-z0-9/-]{6,30}$/;

export type FeeRow = { amount: string; description: string; reference: string };
export type OtherRow = { amount: string; reason: string };
export type OpenCaseInput = {
  reason: string;
  commission: string;
  commissionReason: string;
  gstOn: boolean;
  gstRate: string;
  gstBase: string;
  gstAmount: string;
  fees: FeeRow[];
  others: OtherRow[];
  redId: string;
};

/** Field-keyed errors for the Open Cancellation form (empty object = valid). Keys: the payload names, `fee-<i>-<part>`, `other-<i>-<part>`. */
export function openCaseErrors(f: OpenCaseInput): Record<string, string> {
  const e: Record<string, string> = {};
  const reason = f.reason.trim();
  if (!reason) e.reason = CANCEL_MSG.reason;
  else if (reason.length > CANCEL_LIMITS.reason) e.reason = `At most ${CANCEL_LIMITS.reason} characters.`;
  // An empty commission / GST amount is sent as 0 (the server default), so it is valid here too.
  const comm = moneyError(f.commission.trim() || "0", true);
  if (comm) e.commissionAmount = comm;
  else if (Number(f.commission) > 0 && !f.commissionReason.trim())
    e.commissionReason = CANCEL_MSG.commissionReason;
  if (f.commissionReason.trim().length > CANCEL_LIMITS.commissionReason)
    e.commissionReason = `At most ${CANCEL_LIMITS.commissionReason} characters.`;
  if (f.gstOn) {
    const r = rateError(f.gstRate);
    if (r) e.gstRate = r;
    if (f.gstBase.trim()) {
      const b = moneyError(f.gstBase, true);
      if (b) e.gstBaseAmount = b;
    }
    const a = moneyError(f.gstAmount.trim() || "0", true);
    if (a) e.gstAmount = a;
  }
  f.fees.forEach((x, i) => {
    const a = moneyError(x.amount, false);
    if (a) e[`fee-${i}-amount`] = a;
    if (!x.description.trim()) e[`fee-${i}-description`] = CANCEL_MSG.feeDescription;
    if (x.reference.trim() && !BANK_REF_RE.test(x.reference.trim()))
      e[`fee-${i}-reference`] = "Enter a valid reference: 6-30 letters, digits, / or -.";
  });
  f.others.forEach((x, i) => {
    const a = moneyError(x.amount, false);
    if (a) e[`other-${i}-amount`] = a;
    if (!x.reason.trim()) e[`other-${i}-reason`] = CANCEL_MSG.otherReason;
  });
  return e;
}

/** The POST /cancellations body (without the idempotency key). GST fields are sent only when GST applies (the server rejects them otherwise). */
export function openCasePayload(f: OpenCaseInput, bookingId: string) {
  return {
    bookingId,
    reason: f.reason.trim(),
    commissionAmount: Number(f.commission.trim() || "0"),
    commissionReason: f.commissionReason.trim() || null,
    gstApplicable: f.gstOn,
    gstRate: f.gstOn && f.gstRate.trim() ? Number(f.gstRate.trim()) : null,
    gstBaseAmount: f.gstOn && f.gstBase.trim() ? Number(f.gstBase.trim()) : null,
    gstAmount: f.gstOn ? Number(f.gstAmount.trim() || "0") : 0,
    governmentFees: f.fees.map((x) => ({
      amount: Number(x.amount.trim()),
      description: x.description.trim(),
      reference: x.reference.trim() || null,
    })),
    otherDeductions: f.others.map((x) => ({ amount: Number(x.amount.trim()), reason: x.reason.trim() })),
    redApprovalId: f.redId || null,
  };
}

/** Record refund payment: amount above 0, 2 decimals, not above the remaining refund shown (the server re-checks against the live remaining). */
export function refundAmountError(raw: string, remaining: number): string | null {
  const m = moneyError(raw, false);
  if (m) return m;
  return Math.round(Number(raw.trim()) * 100) > Math.round(remaining * 100)
    ? CANCEL_MSG.refundAboveRemaining
    : null;
}
export function refundDateError(paidOn: string, today?: string): string | null {
  if (!isRealIsoDate(paidOn)) return CANCEL_MSG.date;
  return isNotFuture(paidOn, today) ? null : CANCEL_MSG.futureDate;
}

/** Withdraw needs a reason (1-500 after trim); an approval remark is optional (at most 500). */
export function withdrawReasonError(raw: string): string | null {
  const s = raw.trim();
  if (!s) return CANCEL_MSG.withdrawReason;
  return s.length > CANCEL_LIMITS.withdrawReason ? `At most ${CANCEL_LIMITS.withdrawReason} characters.` : null;
}
export function approveRemarkError(raw: string): string | null {
  return raw.trim().length > CANCEL_LIMITS.approveRemark
    ? `At most ${CANCEL_LIMITS.approveRemark} characters.`
    : null;
}
