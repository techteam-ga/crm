import { describe, expect, it } from "vitest";
import {
  associateCreateSchema,
  associateDecisionSchema,
  associateJoinSchema,
  commissionSettingSchema,
  onboardingCompleteSchema,
  investmentCreateSchema,
  normalizeMobile,
  payoutPaidSchema,
  promotionDecisionSchema,
  rankRulesSchema,
  salesQuerySchema,
} from "@/lib/schemas";
import { salesCsv } from "@/server/services/sales";

const U = "6f1c2d3e-4b5a-4c6d-8e7f-90a1b2c3d4e5";

describe("mobile numbers", () => {
  it("normalises spaces, dashes, +91 and a leading 0", () => {
    expect(normalizeMobile("+91 98765-43210")).toBe("9876543210");
    expect(normalizeMobile("09876543210")).toBe("9876543210");
    expect(normalizeMobile("919876543210")).toBe("9876543210");
  });
});

describe("public Join Form schema", () => {
  const ok = {
    sponsorCode: "sp-0a1b2c3d",
    fullName: " Asha ",
    mobile: "98765 43210",
    email: "",
    loginId: " Asha.K ",
    password: "secret123",
    confirmPassword: "secret123",
  };
  it("accepts a valid request and normalises code, name, mobile and empty email", () => {
    const r = associateJoinSchema.parse(ok);
    expect(r).toMatchObject({
      sponsorCode: "SP-0A1B2C3D",
      fullName: "Asha",
      mobile: "9876543210",
      email: null,
    });
  });
  it("refuses anything that could choose the rank, status, code or sponsor id (strict)", () => {
    for (const extra of [
      { rankId: U },
      { status: "active" },
      { associateCode: "X" },
      { sponsorId: U },
      { approvalStatus: "approved" },
    ])
      expect(associateJoinSchema.safeParse({ ...ok, ...extra }).success).toBe(false);
  });
  it("validates code format, name and mobile", () => {
    expect(associateJoinSchema.safeParse({ ...ok, sponsorCode: "DEV-ASC-000001" }).success).toBe(
      false,
    );
    expect(associateJoinSchema.safeParse({ ...ok, fullName: "  " }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...ok, mobile: "12345" }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...ok, mobile: "5876543210" }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...ok, email: "not-an-email" }).success).toBe(false);
  });
  it("requires a well-formed User ID and matching passwords (self-registration login)", () => {
    expect(associateJoinSchema.parse(ok).loginId).toBe("asha.k");
    expect(associateJoinSchema.safeParse({ ...ok, loginId: "ab" }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...ok, loginId: "bad id!" }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...ok, confirmPassword: "other123" }).success).toBe(
      false,
    );
    const { password: _p, ...noPass } = ok;
    void _p;
    expect(associateJoinSchema.safeParse(noPass).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...ok, dateOfBirth: "2026-02-30" }).success).toBe(false);
    expect(
      associateJoinSchema.safeParse({ ...ok, dateOfBirth: "1990-05-01", city: "Pune" }).success,
    ).toBe(true);
  });
});

describe("Complete Profile schema (after approval)", () => {
  const ok = {
    addressLine: "12 MG Road",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411001",
    pan: "abcde1234f",
    aadhaar: "2341 2341 2346",
    bankAccountHolder: "Asha K",
    bankAccountNumber: "1234 5678 9012",
    bankIfsc: "hdfc0001234",
    nomineeName: "Ravi K",
  };
  it("accepts a complete profile and normalises PAN, Aadhaar, account number and IFSC", () => {
    const r = onboardingCompleteSchema.parse(ok);
    expect(r).toMatchObject({
      pan: "ABCDE1234F",
      aadhaar: "234123412346",
      bankAccountNumber: "123456789012",
      bankIfsc: "HDFC0001234",
    });
  });
  it("refuses bad identity / bank values, a missing nominee and unknown keys", () => {
    for (const bad of [
      { pan: "ABC" },
      { aadhaar: "234123412345" }, // Verhoeff check fails
      { pincode: "011001" },
      { bankIfsc: "HDFC1001234" },
      { bankAccountNumber: "12ab" },
      { nomineeName: " " },
      { userId: U },
      { onboardingStatus: "active" },
    ])
      expect(
        onboardingCompleteSchema.safeParse({ ...ok, ...bad }).success,
        JSON.stringify(bad),
      ).toBe(false);
  });
});

describe("associate / decision / promotion schemas", () => {
  it("create accepts an optional sponsor and contact; refuses unknown keys", () => {
    const base = { fullName: "Anil", rankId: U, joiningDate: "2026-01-01", idempotencyKey: U };
    expect(
      associateCreateSchema.safeParse({ ...base, sponsorId: U, mobile: "9876543210" }).success,
    ).toBe(true);
    expect(associateCreateSchema.safeParse({ ...base, sponsorCode: "SP-1" }).success).toBe(false);
    expect(associateCreateSchema.safeParse({ ...base, mobile: "12" }).success).toBe(false);
  });
  it("rejecting needs a reason; approving does not", () => {
    expect(associateDecisionSchema.safeParse({ approve: true }).success).toBe(true);
    expect(associateDecisionSchema.safeParse({ approve: false }).success).toBe(false);
    expect(associateDecisionSchema.safeParse({ approve: false, reason: "dup" }).success).toBe(true);
    expect(promotionDecisionSchema.safeParse({ approve: false }).success).toBe(false);
    expect(promotionDecisionSchema.safeParse({ approve: true }).success).toBe(true);
  });
});

describe("payout, rules, settings, investor schemas", () => {
  it("Mark Paid needs a real date and a reference", () => {
    expect(payoutPaidSchema.safeParse({ paidOn: "2026-01-31", reference: "UTR123456" }).success).toBe(
      true,
    );
    expect(payoutPaidSchema.safeParse({ paidOn: "2026-02-30", reference: "UTR123456" }).success).toBe(
      false,
    );
    expect(payoutPaidSchema.safeParse({ paidOn: "2026-01-31", reference: " " }).success).toBe(
      false,
    );
  });
  it("rank rules: percentages 0-100, counts are whole numbers, nulls allowed (= Needs a rule)", () => {
    const base = {
      directPct: null,
      leadershipPct: null,
      reviewMonths: null,
      salesTarget: null,
      achievePercent: null,
      teamRequired: null,
      activeRequired: null,
      eligibleRequired: null,
    };
    expect(rankRulesSchema.safeParse(base).success).toBe(true);
    expect(rankRulesSchema.safeParse({ ...base, directPct: 101 }).success).toBe(false);
    expect(rankRulesSchema.safeParse({ ...base, salesTarget: 1.5 }).success).toBe(false);
    expect(rankRulesSchema.safeParse({ ...base, reviewMonths: 0 }).success).toBe(false);
    expect(rankRulesSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });
  it("only the allow-listed settings can be edited", () => {
    expect(
      commissionSettingSchema.safeParse({ key: "commission.incentive_per_plot", value: 3000 })
        .success,
    ).toBe(true);
    expect(
      commissionSettingSchema.safeParse({ key: "security.lockout_minutes", value: 1 }).success,
    ).toBe(false);
  });
  it("investor form: amount > 0 with 2 decimals, optional sponsor code in the right format", () => {
    const base = { fullName: "Ira", amount: 1000, idempotencyKey: U };
    expect(investmentCreateSchema.safeParse(base).success).toBe(true);
    expect(investmentCreateSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    expect(investmentCreateSchema.safeParse({ ...base, amount: 10.123 }).success).toBe(false);
    expect(investmentCreateSchema.safeParse({ ...base, sponsorCode: "SP-ABCDEF12" }).success).toBe(
      true,
    );
    expect(investmentCreateSchema.safeParse({ ...base, sponsorCode: "nope" }).success).toBe(false);
    expect(investmentCreateSchema.safeParse({ ...base, sponsorCode: "" }).success).toBe(true);
  });
});

describe("sales tracking query and CSV", () => {
  it("defaults to the individual view and validates dates and views", () => {
    expect(salesQuerySchema.parse({}).view).toBe("individual");
    expect(salesQuerySchema.safeParse({ view: "weird" }).success).toBe(false);
    expect(salesQuerySchema.safeParse({ from: "2026-13-01" }).success).toBe(false);
  });
  it("CSV escapes quotes and keeps two decimals", () => {
    const csv = salesCsv({
      view: "individual",
      rows: [{ key: "1", label: 'A "Q" B', sub: null, count: 2, value: 10 }],
      totalCount: 2,
      totalValue: 10,
    });
    expect(csv.split("\n")[1]).toBe('"A ""Q"" B","","2","10.00"');
  });
});
