import { describe, expect, it } from "vitest";
import {
  AMOUNT_MESSAGE,
  amountError,
  dateRangeBounds,
  dateRangeError,
  instalmentOptionLabel,
  reasonError,
  remarkError,
  scheduleReady,
  scheduleRowErrors,
} from "@/lib/finance-form-rules";
import { emiRedDecisionSchema, emiScheduleSchema, reasonSchema } from "@/lib/schemas";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sched = (instalments: unknown) => ({ bookingId: U(1), customerId: U(2), instalments });

describe("amountError mirrors the server money rule", () => {
  it("accepts plain amounts above 0 with at most 2 decimals; empty is not an error yet", () => {
    for (const ok of ["", "1", "1500.5", "1500.50", "0.01", "999999999999.99"]) expect(amountError(ok), ok).toBeNull();
  });
  it("refuses zero, a trailing dot, too many decimals or digits", () => {
    for (const bad of ["0", "0.00", "1.", "1.234", "1000000000000", "1e5", "-1", "abc"])
      expect(amountError(bad), bad).toBe(AMOUNT_MESSAGE);
  });
});

describe("reason / remark (same limits as reasonSchema / emiRedDecisionSchema)", () => {
  it("reason needs 3-500 characters after trimming", () => {
    expect(reasonError("  ab ")).toMatch(/at least 3/);
    expect(reasonError("abc")).toBeNull();
    expect(reasonError("x".repeat(501))).toMatch(/At most 500/);
    for (const v of ["ab", "abc", "x".repeat(500), "x".repeat(501)])
      expect(reasonError(v) === null, v.length.toString()).toBe(reasonSchema.safeParse({ reason: v }).success);
  });
  it("remark is required and at most 500", () => {
    expect(remarkError("   ")).toBe("A remark is required.");
    expect(remarkError("ok")).toBeNull();
    for (const v of ["", " ", "a", "x".repeat(500), "x".repeat(501)])
      expect(remarkError(v) === null).toBe(emiRedDecisionSchema.safeParse({ remark: v }).success);
  });
});

describe("date range filters", () => {
  it("from must be on or before to; either end may be empty", () => {
    expect(dateRangeError("", "2026-10-01")).toBeNull();
    expect(dateRangeError("2026-10-01", "")).toBeNull();
    expect(dateRangeError("2026-10-01", "2026-10-01")).toBeNull();
    expect(dateRangeError("2026-10-02", "2026-10-01")).toMatch(/on or before/);
  });
  it("links min / max", () => {
    expect(dateRangeBounds("2026-10-01", "2026-10-31")).toEqual({ fromMax: "2026-10-31", toMin: "2026-10-01" });
    expect(dateRangeBounds("", "")).toEqual({ fromMax: undefined, toMin: undefined });
  });
});

describe("instalment option label", () => {
  it("shows number, due date, amount and remaining", () => {
    const l = instalmentOptionLabel({ seq: 2, dueDate: "2026-11-10", amount: 100000, remainingAmount: 25000.5 });
    expect(l).toMatch(/^No\. 2 · due /);
    expect(l).toContain("1,00,000");
    expect(l).toMatch(/25,000\.50 remaining$/);
  });
});

describe("EMI schedule rows (client) agree with emiScheduleSchema (server)", () => {
  it("flags non-real dates, non-increasing dates and bad amounts", () => {
    expect(scheduleRowErrors({ dueDate: "2026-02-30", amount: "10" }, null).dueDate).toMatch(/real date/);
    expect(scheduleRowErrors({ dueDate: "2026-11-10", amount: "10" }, "2026-11-10").dueDate).toMatch(/after the previous/);
    expect(scheduleRowErrors({ dueDate: "2026-11-11", amount: "0" }, "2026-11-10").amount).toBe(AMOUNT_MESSAGE);
    expect(scheduleRowErrors({ dueDate: "", amount: "" }, null)).toEqual({ dueDate: null, amount: null });
  });
  const cases: { rows: { dueDate: string; amount: string }[] }[] = [
    { rows: [{ dueDate: "2027-01-10", amount: "5000" }] },
    { rows: [{ dueDate: "2027-01-10", amount: "5000" }, { dueDate: "2027-02-10", amount: "5000.25" }] },
    { rows: [{ dueDate: "2027-01-10", amount: "5000" }, { dueDate: "2027-01-10", amount: "5000" }] },
    { rows: [{ dueDate: "2027-02-10", amount: "5000" }, { dueDate: "2027-01-10", amount: "5000" }] },
    { rows: [{ dueDate: "2027-02-30", amount: "5000" }] },
    { rows: [{ dueDate: "2027-01-10", amount: "0" }] },
  ];
  it.each(cases)("same verdict for %j", ({ rows }) => {
    const server = emiScheduleSchema.safeParse(
      sched(rows.map((r, i) => ({ seq: i + 1, dueDate: r.dueDate, amount: Number(r.amount) }))),
    ).success;
    expect(scheduleReady(rows)).toBe(server);
  });
  it("server refuses out-of-order sequence numbers", () => {
    const r = emiScheduleSchema.safeParse(
      sched([
        { seq: 2, dueDate: "2027-01-10", amount: 1 },
        { seq: 1, dueDate: "2027-02-10", amount: 1 },
      ]),
    );
    expect(r.success).toBe(false);
  });
  it("an empty row is not ready", () => {
    expect(scheduleReady([{ dueDate: "", amount: "" }])).toBe(false);
  });
});
