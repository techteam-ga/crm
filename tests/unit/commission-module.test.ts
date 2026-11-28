import { describe, expect, it } from "vitest";
import {
  COMMISSION_SETTING_KEYS,
  SETTING_META,
  cleanDescription,
  ruleError,
  sanitizeLimited,
  settingValueError,
} from "@/lib/rank-rules-form";
import {
  commissionQuerySchema,
  commissionSettingSchema,
  investorQuerySchema,
  payoutQuerySchema,
  payoutRejectSchema,
} from "@/lib/schemas";

/** Commission module review (2026-11-24): validation and query shapes for Commission Statement, Incentives, Payouts, Investors, Commission Rules. */
describe("commission settings: per-key limits mirror rpc_update_commission_setting", () => {
  const ok = (key: string, value: number) => commissionSettingSchema.safeParse({ key, value }).success;

  it("every editable key has a human label, unit and limit", () => {
    for (const k of COMMISSION_SETTING_KEYS) {
      expect(SETTING_META[k].label.length).toBeGreaterThan(3);
      expect(SETTING_META[k].label).not.toContain(".");
      expect(SETTING_META[k].unit).toBeTruthy();
    }
  });

  it("percent settings are 0-100 (the old schema accepted up to 100,000,000)", () => {
    expect(ok("commission.sponsor_investor_pct", 5)).toBe(true);
    expect(ok("commission.sponsor_investor_pct", 100)).toBe(true);
    expect(ok("commission.sponsor_investor_pct", 100.01)).toBe(false);
    expect(ok("commission.sponsor_investor_pct", 250)).toBe(false);
    expect(ok("commission.incentive_achieve_percent", 101)).toBe(false);
    expect(ok("commission.sponsor_investor_pct", -1)).toBe(false);
    expect(ok("commission.sponsor_investor_pct", 5.555)).toBe(false);
  });

  it("days and rank level are whole numbers in range", () => {
    expect(ok("commission.active_associate_days", 90)).toBe(true);
    expect(ok("commission.active_associate_days", 0)).toBe(false);
    expect(ok("commission.active_associate_days", 90.5)).toBe(false);
    expect(ok("associates.sponsor_code_min_rank_level", 2)).toBe(true);
    expect(ok("associates.sponsor_code_min_rank_level", 0)).toBe(false);
    expect(ok("associates.sponsor_code_min_rank_level", 10)).toBe(false);
    expect(ok("associates.sponsor_code_min_rank_level", 1.5)).toBe(false);
  });

  it("the incentive amount is money (2 decimals) and non-key settings are refused", () => {
    expect(ok("commission.incentive_per_plot", 3000)).toBe(true);
    expect(ok("commission.incentive_per_plot", 3000.5)).toBe(true);
    expect(ok("commission.incentive_per_plot", 3000.555)).toBe(false);
    expect(ok("security.lockout_minutes", 1)).toBe(false);
    expect(commissionSettingSchema.safeParse({ key: "commission.incentive_per_plot", value: "3000" }).success).toBe(false);
    expect(
      commissionSettingSchema.safeParse({ key: "commission.incentive_per_plot", value: 1, extra: 1 }).success,
    ).toBe(false);
  });

  it("the editor's live check gives the same answer and a readable message", () => {
    expect(settingValueError("commission.sponsor_investor_pct", "")).toBe("Required");
    expect(settingValueError("commission.sponsor_investor_pct", "150")).toMatch(/between 0-100/);
    expect(settingValueError("commission.active_associate_days", "9.5")).toMatch(/whole number/);
    expect(settingValueError("commission.incentive_per_plot", "3000")).toBeNull();
  });

  it("the live sanitiser keeps digits within the key's limit", () => {
    const lim = SETTING_META["commission.sponsor_investor_pct"].limit;
    expect(sanitizeLimited("12a.345", lim)).toBe("12.34");
    expect(sanitizeLimited("1234", lim)).toBe("123");
    const days = SETTING_META["commission.active_associate_days"].limit;
    // a whole-number cell keeps the decimal visible and flags it, never rewrites it into another number
    expect(sanitizeLimited("90.5", days)).toBe("90.5");
    expect(settingValueError("commission.active_associate_days", "90.5")).toMatch(/whole number/);
  });

  it("typing a decimal into a whole-number cell, key by key, never yields a different savable number (was 90.5 → 905)", () => {
    const days = SETTING_META["commission.active_associate_days"].limit;
    const typed = [..."90.5"].reduce((v, ch) => sanitizeLimited(v + ch, days), "");
    expect(typed).toBe("90.5");
    expect(settingValueError("commission.active_associate_days", typed)).toMatch(/whole number/);
    // same for a rank-rule count cell
    const months = [..."12.5"].reduce((v, ch) => sanitizeLimited(v + ch, { min: 1, max: 120, decimals: 0 }), "");
    expect(months).toBe("12.5");
    expect(ruleError("reviewMonths", months)).toMatch(/whole number/);
  });
});

describe("rank rules (unchanged limits, still enforced)", () => {
  it("empty is allowed (Needs a rule); out of range and wrong shape are refused", () => {
    expect(ruleError("directPct", "")).toBeNull();
    expect(ruleError("directPct", "4.25")).toBeNull();
    expect(ruleError("directPct", "100.5")).toMatch(/between/);
    expect(ruleError("reviewMonths", "0")).toMatch(/between/);
    expect(ruleError("salesTarget", "1.5")).toMatch(/whole number/);
  });
});

describe("setting descriptions are shown without register codes", () => {
  it("drops the placeholder prefix and FR / OI / CD / Q references", () => {
    expect(
      cleanDescription(
        'PLACEHOLDER – client to confirm (OI-7): an associate is "active" if he made at least one eligible sale in this many days.',
      ),
    ).toBe('An associate is "active" if he made at least one eligible sale in this many days.');
    expect(
      cleanDescription(
        "Sheet note (30 Sep): ₹3,000 incentive per eligible plot when 100% of the individual sales target is achieved (FR-COM-009).",
      ),
    ).toBe("₹3,000 incentive per eligible plot when 100% of the individual sales target is achieved.");
    expect(cleanDescription("Client 30-Sep (FR-COM-010): a sponsor earns this % of an investor's verified investment.")).toBe(
      "A sponsor earns this % of an investor's verified investment.",
    );
    expect(cleanDescription("lowest rank level that holds a Sponsor Code (2 = SPA, per FR-ASC-003).")).toBe(
      "Lowest rank level that holds a Sponsor Code (2 = SPA).",
    );
    expect(cleanDescription(null)).toBeNull();
  });
});

describe("list query schemas: search, filters, dates, page", () => {
  it("commission list accepts an associate search and refuses junk", () => {
    const r = commissionQuerySchema.parse({ q: "  Asha ", type: "direct", status: "paid", page: "2" });
    expect(r).toMatchObject({ q: "Asha", type: "direct", status: "paid", page: 2 });
    expect(commissionQuerySchema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
    expect(commissionQuerySchema.safeParse({ type: "bonus" }).success).toBe(false);
    expect(commissionQuerySchema.safeParse({ from: "2026-02-30" }).success).toBe(false);
    expect(commissionQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(commissionQuerySchema.safeParse({ page: "10001" }).success).toBe(false);
  });

  it("payout list accepts search, stage and a generated-on range", () => {
    expect(
      payoutQuerySchema.parse({ q: "DEV-ASC", status: "verified", from: "2026-11-01", to: "2026-11-24" }),
    ).toMatchObject({ q: "DEV-ASC", status: "verified", from: "2026-11-01", to: "2026-11-24", page: 1 });
    expect(payoutQuerySchema.safeParse({ status: "pending" }).success).toBe(false);
    expect(payoutQuerySchema.safeParse({ from: "24-11-2026" }).success).toBe(false);
  });

  it("investor list accepts search and payment status", () => {
    expect(investorQuerySchema.parse({ q: "98765", status: "pending" })).toMatchObject({
      q: "98765",
      status: "pending",
      page: 1,
    });
    expect(investorQuerySchema.safeParse({ status: "verified" }).success).toBe(false);
  });

  it("a payout reject reason is required and at most 500 characters", () => {
    expect(payoutRejectSchema.safeParse({ reason: "   " }).success).toBe(false);
    expect(payoutRejectSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(payoutRejectSchema.safeParse({ reason: "Wrong plot" }).success).toBe(true);
  });
});
