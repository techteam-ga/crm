/**
 * Indian identity / contact / bank-reference validators. Pure functions shared by the browser forms (live feedback,
 * input sanitising) and the server zod schemas (`src/lib/schemas.ts`), so both sides apply exactly the same rules.
 *
 * Formats (PLACEHOLDER – client to confirm the UTR length range, see docs/CLIENT_DECISIONS_REQUIRED.md):
 * - Mobile: 10 digits starting 6-9 (a leading +91 / 91 / 0 and spaces / dashes are tolerated and stripped).
 * - Aadhaar: 12 digits, first digit 2-9, Verhoeff check digit (UIDAI).
 * - PAN: AAAAA9999A (5 letters, 4 digits, 1 letter).
 * - GSTIN: 2-digit state code (01-38 / 97 / 99) + PAN + entity digit (1-9 / A-Z) + "Z" + check character.
 * - UTR: 12-22 upper-case letters / digits with at least 8 digits, not one repeated character (UPI / IMPS RRN 12 digits,
 *   NEFT e.g. SBIN + 12, RTGS 22). Free text such as "ANYTHINGYOULIKE" is refused.
 * - Bank / cheque reference: 6-30 letters, digits, "/" or "-".
 * - IFSC: 4 letters + "0" + 6 letters / digits. Bank account: 6-20 digits. Sponsor Code: "SP-" + 8 hex characters.
 * - Person name (PLACEHOLDER name rule – owner-approved 2026-11-23, client to confirm): letters of any script (incl. combining marks), space,
 *   dot, apostrophe, hyphen; 2-120 characters after trimming and collapsing spaces; at least one letter; no digits / symbols / emoji.
 *   City / state ("place") use the same character set, 2-80 characters.
 * - Money: at most 12 integer digits and 2 decimals (NUMERIC(14,2)).
 * - Dates: YYYY-MM-DD real calendar dates; "today" is India time (Asia/Kolkata).
 */
import { todayIst } from "./payments";

export { todayIst };

export const MOBILE_RE = /^[6-9][0-9]{9}$/;
export const AADHAAR_RE = /^[2-9][0-9]{11}$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const UTR_RE = /^[A-Z0-9]{12,22}$/;
export const BANK_REF_RE = /^[A-Za-z0-9/-]{6,30}$/;
/** Local part: no leading / trailing / consecutive dots; domain: dot-separated labels ending in a TLD of 2+ letters. Max 254 overall. */
export const EMAIL_RE = /^[^\s@.]+(\.[^\s@.]+)*@([^\s@.]+\.)+[A-Za-z]{2,}$/;
export const PINCODE_RE = /^[1-9][0-9]{5}$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const BANK_ACCOUNT_RE = /^[0-9]{6,20}$/;
export const SPONSOR_CODE_RE = /^SP-[0-9A-F]{8}$/;

/* ---- Person names / places (PLACEHOLDER name rule – owner-approved 2026-11-23, client to confirm) ---------------------------------------- */
export const NAME_MIN = 2;
export const NAME_MAX = 120;
export const PLACE_MAX = 80;
/** Allowed characters: any letter / combining mark, space, dot, apostrophe (straight or typographic), hyphen. */
export const NAME_CHARS_RE = /^[\p{L}\p{M} .'’-]+$/u;
const HAS_LETTER_RE = /\p{L}/u;
/** Trim and collapse internal whitespace: "  Asha   Rani " → "Asha Rani". */
export const normalizeName = (raw: string): string => raw.trim().replace(/\s+/g, " ");
/** Character-set check only (no length): allowed characters and at least one letter. */
export const hasNameChars = (raw: string): boolean => {
  const n = normalizeName(raw);
  return NAME_CHARS_RE.test(n) && HAS_LETTER_RE.test(n);
};
const nameLike = (raw: string, max: number) => {
  const n = normalizeName(raw);
  return n.length >= NAME_MIN && n.length <= max && hasNameChars(n);
};
export const isValidName = (raw: string) => nameLike(raw, NAME_MAX);
export const isValidPlace = (raw: string) => nameLike(raw, PLACE_MAX);
const sanitizeNameLike = (raw: string, max: number) =>
  raw
    .replace(/\s/g, " ")
    .replace(/[^\p{L}\p{M} .'’-]/gu, "")
    .replace(/^ +/, "")
    .replace(/ {2,}/g, " ")
    .slice(0, max);

/* ---- Inventory text (projects / plots) ----------------------------------------------------------------------------------------------------- */
/** Plot No.: starts with a letter or digit; then letters, digits, space, dot, slash or hyphen ("A-12", "B/7", "12"). */
export const PLOT_NO_RE = /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/;
/** Plot size: letters, digits, space and x × * . ' " / - ("30x40 ft", "30 × 40"). */
export const PLOT_SIZE_RE = /^[A-Za-z0-9 x×*.'"/-]+$/;
/** Project name / location: letters, digits, space and & . , ' ’ ( ) / - ; must contain a letter. */
export const PROJECT_TEXT_RE = /^[\p{L}\p{M}0-9 &.,'’()/-]+$/u;
export const isValidPlotNo = (raw: string) => PLOT_NO_RE.test(raw.trim());
export const isValidPlotSize = (raw: string) => PLOT_SIZE_RE.test(raw.trim());
export const isValidProjectText = (raw: string) => {
  const n = normalizeName(raw);
  return PROJECT_TEXT_RE.test(n) && HAS_LETTER_RE.test(n);
};
/** Live-typing filters: drop characters the field can never hold. */
export const sanitizePlotNo = (raw: string, max = 30) =>
  raw
    .replace(/[^A-Za-z0-9 ./-]/g, "")
    .replace(/^[^A-Za-z0-9]+/, "")
    .replace(/ {2,}/g, " ")
    .slice(0, max);
export const sanitizePlotSize = (raw: string, max = 40) =>
  raw
    .replace(/[^A-Za-z0-9 x×*.'"/-]/g, "")
    .replace(/^ +/, "")
    .replace(/ {2,}/g, " ")
    .slice(0, max);
export const sanitizeProjectText = (raw: string, max: number) =>
  raw
    .replace(/\s/g, " ")
    .replace(/[^\p{L}\p{M}0-9 &.,'’()/-]/gu, "")
    .replace(/^ +/, "")
    .replace(/ {2,}/g, " ")
    .slice(0, max);

/* ---- Money --------------------------------------------------------------------------------------------------------------------------------- */
/** Largest amount NUMERIC(14,2) holds (same value as MAX_PAYMENT_AMOUNT in ./payments). */
export const MAX_MONEY = 999_999_999_999.99;
/**
 * Live money-input sanitiser: keeps digits and ONE dot, at most `maxDecimals` decimals and `maxIntDigits` integer digits, drops leading zeros
 * ("007" → "7", "00.5" → "0.5", ".5" → "0.5"). Commas / spaces / ₹ from a paste are removed. Never rounds.
 */
export function sanitizeMoney(
  raw: string,
  opts: { maxIntDigits?: number; maxDecimals?: number } = {},
): string {
  const { maxIntDigits = 12, maxDecimals = 2 } = opts;
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return "";
  const dot = cleaned.indexOf(".");
  let int = dot === -1 ? cleaned : cleaned.slice(0, dot);
  const dec = dot === -1 ? null : cleaned.slice(dot + 1).replace(/\./g, "");
  int = int.replace(/^0+(?=\d)/, "");
  if (int === "" && dec !== null) int = "0";
  int = int.slice(0, maxIntDigits);
  if (maxDecimals <= 0 || dec === null) return int;
  return `${int}.${dec.slice(0, maxDecimals)}`;
}
/**
 * A typed money value: plain decimal, at most 12 integer digits and 2 decimals (a trailing "." while typing is tolerated), not above MAX_MONEY.
 * Above zero unless `allowZero`.
 */
export function isValidMoneyInput(raw: string, opts: { allowZero?: boolean } = {}): boolean {
  const s = raw.trim();
  if (!/^\d{1,12}(\.\d{0,2})?$/.test(s)) return false;
  const n = Number(s);
  if (!Number.isFinite(n) || n > MAX_MONEY) return false;
  return opts.allowZero ? n >= 0 : n > 0;
}

/* ---- Dates (YYYY-MM-DD, India time) ------------------------------------------------------------------------------------------------------- */
export const MIN_YEAR = 1900;
/** PLACEHOLDER minimum age for a date of birth (owner-approved 2026-11-23, client to confirm). */
export const MIN_AGE_YEARS = 18;
/** A real calendar date in YYYY-MM-DD (rejects 2026-13-01 / 2026-02-30). */
export function isRealIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
/** On or before today (India time). Compares YYYY-MM-DD strings. */
export const isNotFuture = (v: string, today: string = todayIst()): boolean =>
  isRealIsoDate(v) && v <= today;
export const isOnOrAfterMinYear = (v: string, minYear = MIN_YEAR): boolean =>
  isRealIsoDate(v) && Number(v.slice(0, 4)) >= minYear;
/** At least `years` old today (a 29-Feb birthday counts from 1 March in non-leap years). */
export function isAdult(dob: string, years = MIN_AGE_YEARS, today: string = todayIst()): boolean {
  if (!isRealIsoDate(dob)) return false;
  const turns = `${String(Number(dob.slice(0, 4)) + years).padStart(4, "0")}${dob.slice(4)}`;
  return turns <= today;
}
/** Earliest date a date-of-birth picker offers (`min`). */
export const MIN_DOB = `${MIN_YEAR}-01-01`;
/**
 * Latest date of birth that passes `isAdult` today (the picker's `max`): today minus `years`; a 29 Feb that does not exist that year steps back to
 * 28 Feb (matching `isAdult`).
 */
export function latestAdultDob(years = MIN_AGE_YEARS, today: string = todayIst()): string {
  const y = String(Number(today.slice(0, 4)) - years).padStart(4, "0");
  const d = `${y}${today.slice(4)}`;
  return isRealIsoDate(d) ? d : `${y}-02-28`;
}
/** Client mirror of the server `dobField` message (null when empty or valid). */
export function dobError(v: string, today: string = todayIst()): string | null {
  if (!v) return null;
  if (!isRealIsoDate(v)) return "Use a real date like 2026-10-31.";
  if (!isOnOrAfterMinYear(v)) return `Enter a date of birth from ${MIN_YEAR} onwards.`;
  if (!isNotFuture(v, today)) return "The date of birth cannot be in the future.";
  if (!isAdult(v, MIN_AGE_YEARS, today)) return `Must be at least ${MIN_AGE_YEARS} years old.`;
  return null;
}
/** Client mirror of the server `pastOrTodayDate` message (null when empty or valid). */
export function pastDateError(v: string, today: string = todayIst()): string | null {
  if (!v) return null;
  if (!isRealIsoDate(v)) return "Use a real date like 2026-10-31.";
  return isNotFuture(v, today) ? null : "The date cannot be in the future.";
}

/** "+91 98765-43210" → "9876543210". Leaves anything that is not a recognised prefix alone (so it fails the check). */
export function normalizeMobile(raw: string): string {
  let d = raw.replace(/[\s-]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
}
export const digitsOnly = (raw: string): string => raw.replace(/\D/g, "");
export const alnumUpper = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

// Verhoeff tables (UIDAI Aadhaar check digit).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
export function verhoeffValid(num: string): boolean {
  let c = 0;
  const digits = num.split("").reverse();
  for (let i = 0; i < digits.length; i++) c = D[c]![P[i % 8]![Number(digits[i])]!]!;
  return c === 0;
}

const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** GSTIN check character (mod-36 Luhn variant used by GSTN). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(first14[i]!);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36]!;
}

export const isValidMobile = (raw: string) => MOBILE_RE.test(normalizeMobile(raw.trim()));
export const isValidAadhaar = (raw: string) => {
  const d = raw.replace(/\s/g, "");
  return AADHAAR_RE.test(d) && verhoeffValid(d);
};
export const isValidPan = (raw: string) => PAN_RE.test(raw.trim().toUpperCase());
export function isValidGstin(raw: string): boolean {
  const g = raw.trim().toUpperCase();
  if (!GSTIN_RE.test(g)) return false;
  const state = Number(g.slice(0, 2));
  if (!((state >= 1 && state <= 38) || state === 97 || state === 99)) return false;
  return gstinCheckChar(g.slice(0, 14)) === g[14];
}
export const isValidUtr = (raw: string) => {
  const u = raw.trim().toUpperCase();
  return UTR_RE.test(u) && (u.match(/[0-9]/g)?.length ?? 0) >= 8 && !/^(.)\1+$/.test(u);
};
export const isValidBankRef = (raw: string) => BANK_REF_RE.test(raw.trim());
export const isValidEmail = (raw: string) => {
  const e = raw.trim();
  return e.length <= 254 && EMAIL_RE.test(e);
};
export const isValidPincode = (raw: string) => PINCODE_RE.test(raw.trim());
export const isValidIfsc = (raw: string) => IFSC_RE.test(raw.trim().toUpperCase());
export const isValidBankAccount = (raw: string) => BANK_ACCOUNT_RE.test(raw.replace(/\s/g, ""));
export const isValidSponsorCode = (raw: string) => SPONSOR_CODE_RE.test(raw.trim().toUpperCase());

/** "234123412346" → "XXXX XXXX 2346" (Aadhaar is never shown in full in lists). */
export const maskAadhaar = (a: string | null | undefined) =>
  a ? `XXXX XXXX ${a.replace(/\s/g, "").slice(-4)}` : "";
/** "234123412346" → "2341 2341 2346" (input display). */
export const groupAadhaar = (raw: string) =>
  digitsOnly(raw)
    .slice(0, 12)
    .replace(/(\d{4})(?=\d)/g, "$1 ");

export const MESSAGES = {
  mobile: "Enter a valid 10-digit mobile number (starts with 6-9).",
  aadhaar: "Enter a valid 12-digit Aadhaar number.",
  pan: "Enter a valid PAN (e.g. ABCDE1234F).",
  gstin: "Enter a valid 15-character GSTIN (e.g. 27ABCDE1234F1Z0).",
  utr: "Enter a valid UTR: 12-22 letters or digits (at least 8 digits), no spaces or symbols.",
  bankRef: "Enter a valid reference: 6-30 letters, digits, / or -.",
  email: "Enter a valid email address.",
  pincode: "Enter a valid 6-digit PIN code.",
  name: "Use letters only (spaces, . ' - allowed), 2-120 characters.",
  place: "Use letters only (spaces, . ' - allowed), 2-80 characters.",
  ifsc: "Enter a valid IFSC (e.g. HDFC0001234).",
  bankAccount: "Enter a valid account number (6-20 digits).",
  sponsorCode: "Enter a valid Sponsor Code.",
  money: "Enter an amount above 0 with at most 2 decimal places.",
} as const;

export type FieldKind = keyof typeof MESSAGES;
const CHECKS: Record<FieldKind, (v: string) => boolean> = {
  mobile: isValidMobile,
  aadhaar: isValidAadhaar,
  pan: isValidPan,
  gstin: isValidGstin,
  utr: isValidUtr,
  bankRef: isValidBankRef,
  email: isValidEmail,
  pincode: isValidPincode,
  name: isValidName,
  place: isValidPlace,
  ifsc: isValidIfsc,
  bankAccount: isValidBankAccount,
  sponsorCode: isValidSponsorCode,
  money: (v) => isValidMoneyInput(v),
};
/** Client helper: `null` when empty-and-optional or valid, else the message. */
export function fieldError(kind: FieldKind, value: string, required = false): string | null {
  if (!value.trim()) return required ? "Required" : null;
  return CHECKS[kind](value) ? null : MESSAGES[kind];
}
/** Live input sanitiser per kind: keeps the user from typing characters that can never be valid. */
export function sanitize(kind: FieldKind, raw: string): string {
  switch (kind) {
    case "mobile": {
      // A pasted "+91 98765-43210" / "098765 43210" keeps the real 10-digit number (not the first 10 digits of the prefix + number).
      const n = normalizeMobile(raw.trim());
      if (digitsOnly(raw).length > 10 && /^[0-9]{10}$/.test(n)) return n;
      return digitsOnly(raw).slice(0, 10);
    }
    case "aadhaar":
      return groupAadhaar(raw);
    case "pan":
      return alnumUpper(raw).slice(0, 10);
    case "gstin":
      return alnumUpper(raw).slice(0, 15);
    case "utr":
      return alnumUpper(raw).slice(0, 22);
    case "pincode":
      return digitsOnly(raw).slice(0, 6);
    case "bankRef":
      return raw.replace(/[^A-Za-z0-9/-]/g, "").slice(0, 30);
    case "email":
      return raw.replace(/\s/g, "").slice(0, 254);
    case "name":
      return sanitizeNameLike(raw, NAME_MAX);
    case "place":
      return sanitizeNameLike(raw, PLACE_MAX);
    case "ifsc":
      return alnumUpper(raw).slice(0, 11);
    case "bankAccount":
      return digitsOnly(raw).slice(0, 20);
    case "sponsorCode":
      return raw
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .slice(0, 11);
    case "money":
      return sanitizeMoney(raw);
  }
}
