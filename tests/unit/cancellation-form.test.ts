// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  approveRemarkError,
  CANCEL_MSG,
  moneyError,
  openCaseErrors,
  openCasePayload,
  rateError,
  refundAmountError,
  refundDateError,
  sanitizeAmount,
  sanitizeRate,
  withdrawReasonError,
  type OpenCaseInput,
} from "@/lib/cancellation-form";
import {
  cancellationApproveSchema,
  cancellationOpenSchema,
  cancellationWithdrawSchema,
  refundPaymentSchema,
} from "@/lib/schemas";

const KEY = "11111111-1111-4111-8111-111111111111";
const BOOKING = "22222222-2222-4222-8222-222222222222";
const base: OpenCaseInput = {
  reason: "Customer withdrew",
  commission: "0",
  commissionReason: "",
  gstOn: false,
  gstRate: "",
  gstBase: "",
  gstAmount: "0",
  fees: [],
  others: [],
  redId: "",
};
const serverOk = (f: OpenCaseInput) =>
  cancellationOpenSchema.safeParse({ ...openCasePayload(f, BOOKING), idempotencyKey: KEY }).success;

describe("cancellation form: live sanitisers", () => {
  it("money keeps digits and one dot, 2 decimals, no leading zeros", () => {
    expect(sanitizeAmount("₹1,00,000.567")).toBe("100000.56");
    expect(sanitizeAmount("-12e3")).toBe("123");
    expect(sanitizeAmount("007")).toBe("7");
    expect(sanitizeAmount("abc")).toBe("");
  });
  it("GST rate keeps 3 integer digits and 4 decimals", () => {
    expect(sanitizeRate("18.123456")).toBe("18.1234");
    expect(sanitizeRate("1234")).toBe("123");
    expect(sanitizeRate("x5%")).toBe("5");
  });
});

describe("cancellation form: field rules match the server", () => {
  it("money: zero only where allowed, max 2 decimals", () => {
    expect(moneyError("0", true)).toBeNull();
    expect(moneyError("0", false)).toBe(CANCEL_MSG.moneyPositive);
    expect(moneyError("", true)).toBe(CANCEL_MSG.moneyZeroOk);
    expect(moneyError("1.", false)).not.toBeNull();
    expect(moneyError("999999999999.99", false)).toBeNull();
  });
  it("GST rate: optional, 0..100, up to 4 decimals", () => {
    expect(rateError("")).toBeNull();
    expect(rateError("18")).toBeNull();
    expect(rateError("100")).toBeNull();
    expect(rateError("100.0001")).toBe(CANCEL_MSG.gstRate);
    expect(rateError("250")).toBe(CANCEL_MSG.gstRate);
  });

  it("a valid form has no errors and its payload passes the server schema", () => {
    const f: OpenCaseInput = {
      ...base,
      commission: "5000",
      commissionReason: "Earned",
      gstOn: true,
      gstRate: "18",
      gstBase: "5000",
      gstAmount: "900",
      fees: [{ amount: "2500.25", description: "Registration", reference: "GOVT/2026/77" }],
      others: [{ amount: "1000", reason: "Handling" }],
      redId: "33333333-3333-4333-8333-333333333333",
    };
    expect(openCaseErrors(f)).toEqual({});
    expect(serverOk(f)).toBe(true);
    expect(openCasePayload(f, BOOKING)).toMatchObject({
      commissionAmount: 5000,
      gstRate: 18,
      gstBaseAmount: 5000,
      gstAmount: 900,
      governmentFees: [{ amount: 2500.25, description: "Registration", reference: "GOVT/2026/77" }],
      otherDeductions: [{ amount: 1000, reason: "Handling" }],
    });
  });

  it("every client error is also a server rejection (no client-only rule)", () => {
    const bad: OpenCaseInput[] = [
      { ...base, reason: "   " },
      { ...base, commission: "10" },
      { ...base, commission: "1.234" },
      { ...base, gstOn: true, gstRate: "101" },
      { ...base, gstOn: true, gstBase: "1.001" },
      { ...base, fees: [{ amount: "0", description: "x", reference: "" }] },
      { ...base, fees: [{ amount: "5", description: " ", reference: "" }] },
      { ...base, fees: [{ amount: "5", description: "x", reference: "ab" }] },
      { ...base, others: [{ amount: "5", reason: "" }] },
    ];
    for (const f of bad) {
      expect(Object.keys(openCaseErrors(f)).length).toBeGreaterThan(0);
      // "" amounts become 0 / NaN in the payload; either way the server refuses it.
      expect(serverOk(f)).toBe(false);
    }
  });

  it("keys the messages per field and per row", () => {
    const e = openCaseErrors({
      ...base,
      reason: "",
      commission: "10",
      fees: [{ amount: "", description: "", reference: "a" }],
      others: [{ amount: "0", reason: "" }],
    });
    expect(e).toMatchObject({
      reason: CANCEL_MSG.reason,
      commissionReason: CANCEL_MSG.commissionReason,
      "fee-0-amount": CANCEL_MSG.moneyPositive,
      "fee-0-description": CANCEL_MSG.feeDescription,
      "other-0-amount": CANCEL_MSG.moneyPositive,
      "other-0-reason": CANCEL_MSG.otherReason,
    });
    expect(e["fee-0-reference"]).toMatch(/valid reference/);
  });

  it("an empty commission / GST amount is 0 on both sides", () => {
    const f = { ...base, commission: "", gstOn: true, gstAmount: "" };
    expect(openCaseErrors(f)).toEqual({});
    expect(serverOk(f)).toBe(true);
    expect(openCasePayload(f, BOOKING)).toMatchObject({ commissionAmount: 0, gstAmount: 0 });
  });

  it("GST off sends no GST details (the server rejects them otherwise)", () => {
    const p = openCasePayload({ ...base, gstRate: "18", gstBase: "10", gstAmount: "5" }, BOOKING);
    expect(p).toMatchObject({ gstApplicable: false, gstRate: null, gstBaseAmount: null, gstAmount: 0 });
    expect(serverOk({ ...base, gstRate: "18", gstAmount: "5" })).toBe(true);
  });
});

describe("refund payment rules", () => {
  it("amount above 0, 2 decimals, never above the remaining refund", () => {
    expect(refundAmountError("50000", 50000)).toBeNull();
    expect(refundAmountError("50000.01", 50000)).toBe(CANCEL_MSG.refundAboveRemaining);
    expect(refundAmountError("0", 50000)).toBe(CANCEL_MSG.moneyPositive);
    expect(refundAmountError("1.005", 50000)).toBe(CANCEL_MSG.moneyPositive);
    expect(refundAmountError("0.1", 0.1)).toBeNull();
  });
  it("paid-on is a real date, not in the future (same as the server)", () => {
    expect(refundDateError("2026-11-23", "2026-11-23")).toBeNull();
    expect(refundDateError("2026-11-24", "2026-11-23")).toBe(CANCEL_MSG.futureDate);
    expect(refundDateError("2026-02-30", "2026-11-23")).toBe(CANCEL_MSG.date);
    expect(refundPaymentSchema.safeParse({ amount: 1, paidOn: "2999-01-01", idempotencyKey: KEY }).success).toBe(
      false,
    );
  });
});

describe("approve / withdraw dialogs", () => {
  it("withdraw needs 1-500 characters, like the server", () => {
    expect(withdrawReasonError("  ")).toBe(CANCEL_MSG.withdrawReason);
    expect(withdrawReasonError("ok")).toBeNull();
    expect(withdrawReasonError("x".repeat(501))).not.toBeNull();
    expect(cancellationWithdrawSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
    expect(cancellationWithdrawSchema.safeParse({ reason: "ok" }).success).toBe(true);
  });
  it("approval remark is optional, at most 500", () => {
    expect(approveRemarkError("")).toBeNull();
    expect(approveRemarkError("x".repeat(500))).toBeNull();
    expect(approveRemarkError("x".repeat(501))).not.toBeNull();
    expect(cancellationApproveSchema.safeParse({ remark: "x".repeat(501) }).success).toBe(false);
  });
});
