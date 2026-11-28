/**
 * Commission Rules (P37) / Promotion Targets (P38) editor: the per-cell limits, mirrored from `rankRulesSchema` / `commissionSettingSchema`
 * (src/lib/schemas.ts) and the database (numeric(5,2) percentages, integer counts). The values themselves are client data (PLACEHOLDER until set);
 * only the input SHAPE is checked here. Pure functions, shared by the editor and its unit tests.
 */
import { sanitizeMoney } from "./validators";

export type RuleField =
  | "directPct"
  | "leadershipPct"
  | "reviewMonths"
  | "salesTarget"
  | "achievePercent"
  | "teamRequired"
  | "activeRequired"
  | "eligibleRequired";

type Limit = { min: number; max: number; decimals: 0 | 2 };
export const RULE_LIMITS: Record<RuleField, Limit> = {
  directPct: { min: 0, max: 100, decimals: 2 },
  leadershipPct: { min: 0, max: 100, decimals: 2 },
  reviewMonths: { min: 1, max: 120, decimals: 0 },
  salesTarget: { min: 1, max: 1_000_000, decimals: 0 },
  achievePercent: { min: 1, max: 100, decimals: 2 },
  teamRequired: { min: 0, max: 100_000, decimals: 0 },
  activeRequired: { min: 0, max: 100_000, decimals: 0 },
  eligibleRequired: { min: 0, max: 100_000, decimals: 0 },
};
/** Commission / career settings (`commissionSettingSchema.value`). */
export const SETTING_LIMIT: Limit = { min: 0, max: 100_000_000, decimals: 2 };

const intDigits = (max: number) => String(Math.trunc(max)).length;
/**
 * Longest text a cell can hold: integer digits + "." + 2 decimals. Whole-number cells get the same room on purpose: a typed decimal must stay
 * visible so the cell can say "Enter a whole number" (see sanitizeLimited).
 */
export const maxLengthOf = (l: Limit) => intDigits(l.max) + 3;

/**
 * Live sanitiser: digits and one dot with at most 2 decimals, no more integer digits than the maximum has.
 * A WHOLE-NUMBER cell keeps a typed dot too, and limitedError flags it ("Enter a whole number", Save disabled). Dropping the dot here instead
 * silently changed the value when typing: "90" + "." → "90", then "5" → "905" (10× the intended value, still inside the limits, savable).
 */
export const sanitizeLimited = (raw: string, l: Limit) => sanitizeMoney(raw, { maxIntDigits: intDigits(l.max), maxDecimals: 2 });

/** null when empty (= "Needs a rule") or in range; otherwise the message. */
export function limitedError(raw: string, l: Limit, opts: { required?: boolean } = {}): string | null {
  const s = raw.trim();
  if (!s) return opts.required ? "Required" : null;
  const re = l.decimals ? /^\d+(\.\d{1,2})?$/ : /^\d+$/;
  const range = `${l.min.toLocaleString("en-IN")}-${l.max.toLocaleString("en-IN")}`;
  if (!re.test(s))
    return l.decimals ? `Enter a number (${range}, up to 2 decimals).` : `Enter a whole number (${range}).`;
  const n = Number(s);
  return n < l.min || n > l.max ? `Must be between ${range}.` : null;
}
export const ruleError = (key: RuleField, raw: string) => limitedError(raw, RULE_LIMITS[key]);
export const settingError = (raw: string) => limitedError(raw, SETTING_LIMIT, { required: true });

/**
 * Per-setting input shape, mirrored from `rpc_update_commission_setting` (the database is the authority): percentages 0-100, the active window a
 * whole number of days, the Sponsor Code rank level a whole rank level. The VALUES stay client data; only the shape is checked. `label` / `unit`
 * are the human names shown instead of the raw setting key.
 */
export type CommissionSettingKey =
  | "commission.incentive_per_plot"
  | "commission.incentive_achieve_percent"
  | "commission.active_associate_days"
  | "commission.sponsor_investor_pct"
  | "associates.sponsor_code_min_rank_level";
export const COMMISSION_SETTING_KEYS = [
  "commission.incentive_per_plot",
  "commission.incentive_achieve_percent",
  "commission.active_associate_days",
  "commission.sponsor_investor_pct",
  "associates.sponsor_code_min_rank_level",
] as const satisfies readonly CommissionSettingKey[];
export const SETTING_META: Record<CommissionSettingKey, { label: string; unit: string; limit: Limit }> = {
  "commission.incentive_per_plot": { label: "Incentive per eligible plot", unit: "₹", limit: SETTING_LIMIT },
  "commission.incentive_achieve_percent": {
    label: "Target share needed for the incentive",
    unit: "%",
    limit: { min: 0, max: 100, decimals: 2 },
  },
  "commission.active_associate_days": {
    label: "Active associate window",
    unit: "days",
    limit: { min: 1, max: 3650, decimals: 0 },
  },
  "commission.sponsor_investor_pct": {
    label: "Investor sponsor commission",
    unit: "%",
    limit: { min: 0, max: 100, decimals: 2 },
  },
  "associates.sponsor_code_min_rank_level": {
    label: "Lowest rank level that gets a Sponsor Code",
    unit: "level",
    limit: { min: 1, max: 9, decimals: 0 },
  },
};
export const isCommissionSettingKey = (k: string): k is CommissionSettingKey => k in SETTING_META;
/** null when valid; otherwise the message (empty is refused: a setting always has a value). */
export const settingValueError = (key: string, raw: string) =>
  limitedError(raw, isCommissionSettingKey(key) ? SETTING_META[key].limit : SETTING_LIMIT, { required: true });

/** Setting descriptions carry register references for the team ("PLACEHOLDER – client to confirm (OI-7): …", "(FR-COM-009)"); the screen shows the plain text (the placeholder flag is a badge). */
export const cleanDescription = (d: string | null) =>
  d
    ? d
        .replace(/^PLACEHOLDER\s*[–-]\s*client to confirm\s*(\([^)]*\))?\s*:?\s*/i, "")
        .replace(/,?\s*per (?:FR|OI|CD|Q)-[\w.-]+/g, "")
        .replace(/\s*\((?:FR|OI|CD|Q)-[^)]*\)/g, "")
        .replace(/^Sheet note(\s*\([^)]*\))?\s*:\s*/i, "")
        .replace(/^Client \d{1,2}-\w{3}\s*:\s*/i, "")
        .trim()
        .replace(/^\w/, (c) => c.toUpperCase()) || null
    : null;
