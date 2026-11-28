/** Settings > Late Penalty (Finance Phase 2 / G7; FR-ACC-005, FR-SET-004, BRD P39). Every value is a PLACEHOLDER (CD-9): OFF by default. */
export const PENALTY_RULES = ["flat", "percent_of_instalment"] as const;
export type PenaltyRule = (typeof PENALTY_RULES)[number];
export const PENALTY_RULE_LABEL: Record<PenaltyRule, string> = {
  flat: "Flat amount per late instalment (₹)",
  percent_of_instalment: "Percent of the instalment amount (%)",
};

export type PenaltySettingsView = {
  enabled: boolean;
  ruleType: PenaltyRule;
  /** rupees (flat) or percent (percent_of_instalment) */
  value: number;
  graceDays: number;
  isPlaceholder: boolean;
};
