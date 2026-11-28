import { isValidMoneyInput } from "./validators";

/**
 * Plot money inputs, mirroring plotSchema (src/lib/schemas.ts): area above 0 and at most 9,999,999,999.99 (10 integer digits); rate and
 * premium zero or more, NUMERIC(14,2) (12 integer digits). At most 2 decimals; empty = not set.
 */
export const PLOT_MONEY_LIMITS = {
  area: { maxIntDigits: 10, maxDecimals: 2 },
  rate: { maxIntDigits: 12, maxDecimals: 2 },
  premium: { maxIntDigits: 12, maxDecimals: 2 },
} as const;
export function plotMoneyError(key: keyof typeof PLOT_MONEY_LIMITS, raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (key === "area")
    return isValidMoneyInput(t) && Number(t) <= 9_999_999_999.99
      ? null
      : "Enter an area above 0 with at most 2 decimal places.";
  return isValidMoneyInput(t, { allowZero: true }) ? null : "Enter 0 or more with at most 2 decimal places.";
}

/**
 * Plot facing picker (FR-PLT-001). The value is still stored as free text (plots.facing, max 30 characters, no migration): the form offers the
 * eight compass directions and "Other", which reveals a text box. A stored value outside the list (legacy free text) opens as "Other" with its
 * text, so nothing is lost on edit.
 */
export const FACING_OPTIONS = [
  "North",
  "South",
  "East",
  "West",
  "North-East",
  "North-West",
  "South-East",
  "South-West",
] as const;
export const FACING_OTHER = "__other__";
export const FACING_MAX = 30;

export type FacingState = { choice: string; other: string };

/** Stored value → picker state. Matching is case-insensitive ("east" opens as East). */
export function facingToState(stored: string | null | undefined): FacingState {
  const t = (stored ?? "").trim();
  if (!t) return { choice: "", other: "" };
  const hit = FACING_OPTIONS.find((o) => o.toLowerCase() === t.toLowerCase());
  return hit ? { choice: hit, other: "" } : { choice: FACING_OTHER, other: t };
}

/** Picker state → value sent to the server (null when nothing is chosen or "Other" is left empty). */
export function facingFromState(s: FacingState): string | null {
  if (!s.choice) return null;
  if (s.choice === FACING_OTHER) return s.other.trim().slice(0, FACING_MAX) || null;
  return s.choice;
}
