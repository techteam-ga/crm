/**
 * Client-side mirrors of the server zod rules for the admin / settings / expense forms (Users, Roles, Masters, Security, Late Penalty, Expenses,
 * Audit / Reports filters). Bounds are READ from the shared zod schemas (`./schemas`) so the browser and the server can never drift apart; the
 * server re-validates everything. Pure functions only (unit-tested in tests/unit/form-rules.test.ts).
 */
import {
  createRoleSchema,
  expenseCreateSchema,
  masterItemSchema,
  penaltySettingsSchema,
  securitySettingsSchema,
} from "./schemas";
import { isNotFuture, isRealIsoDate, todayIst } from "./validators";

type Bounds = { min: number; max: number };
type NumLike = { minValue: number | null; maxValue: number | null };
const boundsOf = (s: NumLike): Bounds => ({
  min: s.minValue ?? 0,
  max: s.maxValue ?? Number.MAX_SAFE_INTEGER,
});

/* ---- User ID (userIdSchema: /^[a-z0-9._-]{4,32}$/ after trim + lower-case) ----------------------------------------------------------------- */
export const USER_ID_MIN = 4;
export const USER_ID_MAX = 32;
export const USER_ID_MESSAGE = "4-32 characters: letters, numbers, dot, underscore or hyphen.";
/** Live sanitiser: lower-cases (the server stores lower-case) and drops characters that can never be valid; at most 32. */
export const sanitizeUserId = (raw: string): string =>
  raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, USER_ID_MAX);
export function userIdError(v: string): string | null {
  if (!v.trim()) return "Required";
  return /^[a-z0-9._-]{4,32}$/.test(v.trim().toLowerCase()) ? null : USER_ID_MESSAGE;
}
/** Temporary password field: the server accepts 1-128 characters (the password policy is applied at first login). */
export const TEMP_PASSWORD_MAX = 128;

/* ---- Roles ----------------------------------------------------------------------------------------------------------------------------------- */
// zod string schemas expose minLength / maxLength (not minValue / maxValue); read them directly.
const strBounds = (s: { minLength: number | null; maxLength: number | null }): Bounds => ({
  min: s.minLength ?? 0,
  max: s.maxLength ?? Number.MAX_SAFE_INTEGER,
});
export const ROLE_NAME_LEN = strBounds(createRoleSchema.shape.name);
export const ROLE_DESCRIPTION_MAX = strBounds(createRoleSchema.shape.description.unwrap()).max;
export function roleNameError(v: string): string | null {
  const n = v.trim().length;
  if (n === 0) return "Required";
  return n < ROLE_NAME_LEN.min || n > ROLE_NAME_LEN.max
    ? `Use ${ROLE_NAME_LEN.min}-${ROLE_NAME_LEN.max} characters.`
    : null;
}

/* ---- Masters --------------------------------------------------------------------------------------------------------------------------------- */
export const MASTER_LABEL_MAX = strBounds(masterItemSchema.shape.label).max;
export const MASTER_CODE_MAX = strBounds(masterItemSchema.shape.code.unwrap().unwrap()).max;
export const MASTER_SORT = boundsOf(masterItemSchema.shape.sortOrder.unwrap());

/* ---- Whole numbers --------------------------------------------------------------------------------------------------------------------------- */
/** Live whole-number sanitiser: digits only, no leading zeros ("007" → "7", "0" stays), at most `maxDigits`. */
export function sanitizeInt(raw: string, maxDigits: number): string {
  const d = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return d.slice(0, maxDigits);
}
/** Number of digits needed for the largest allowed value (maxLength for the input). */
export const digitsFor = (b: Bounds): number => String(Math.trunc(b.max)).length;
export function intRangeError(raw: string, b: Bounds, required = true): string | null {
  const s = raw.trim();
  if (!s) return required ? "Required" : null;
  if (!/^\d+$/.test(s)) return "Enter a whole number.";
  const n = Number(s);
  return n < b.min || n > b.max ? `Enter a whole number from ${b.min} to ${b.max}.` : null;
}
export const rangeHint = (b: Bounds) => `Allowed: ${b.min}–${b.max}.`;

/* ---- Security settings ----------------------------------------------------------------------------------------------------------------------- */
export const SECURITY_BOUNDS = {
  sessionTimeoutMinutes: boundsOf(securitySettingsSchema.shape.sessionTimeoutMinutes),
  maxFailedLogins: boundsOf(securitySettingsSchema.shape.maxFailedLogins),
  lockoutMinutes: boundsOf(securitySettingsSchema.shape.lockoutMinutes),
  passwordMinLength: boundsOf(securitySettingsSchema.shape.passwordMinLength),
} as const;
export type SecurityKey = keyof typeof SECURITY_BOUNDS;

/* ---- Late penalty ---------------------------------------------------------------------------------------------------------------------------- */
export const PENALTY_GRACE = boundsOf(penaltySettingsSchema.shape.graceDays);
export const PENALTY_PERCENT_MAX = 100;
/** Same rules as penaltySettingsSchema: 0 or more, at most 2 decimals, percent ≤ 100, above 0 when enabling. */
export function penaltyValueError(
  raw: string,
  rule: "flat" | "percent_of_instalment",
  enabled: boolean,
): string | null {
  const s = raw.trim();
  if (!s) return "Enter a value.";
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return "Enter a number with at most 2 decimal places.";
  const n = Number(s);
  if (rule === "percent_of_instalment" && n > PENALTY_PERCENT_MAX)
    return "A percentage cannot exceed 100.";
  if (enabled && n <= 0) return "Set a value above 0 before enabling the penalty.";
  return null;
}

/* ---- Expenses -------------------------------------------------------------------------------------------------------------------------------- */
// Date-range and reason rules live in ./finance-form-rules (dateRangeError / dateRangeBounds / reasonError).
export const EXPENSE_DESCRIPTION_MAX = strBounds(
  expenseCreateSchema.shape.description.unwrap(),
).max;
/** Expense date (pastOrTodayDate): a real YYYY-MM-DD on or before today (India time). */
export function expenseDateError(v: string, today: string = todayIst()): string | null {
  if (!v) return "Enter the expense date.";
  if (!isRealIsoDate(v)) return "Use a real date like 2026-10-31.";
  return isNotFuture(v, today) ? null : "The date cannot be in the future.";
}
