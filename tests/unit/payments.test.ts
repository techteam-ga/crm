// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { formatDay, formatRupees } from "@/lib/format";
import { isValidMoneyNumber, isValidMoneyText, MAX_PAYMENT_AMOUNT, todayIst } from "@/lib/payments";
import { paymentCreateSchema, paymentListQuerySchema } from "@/lib/schemas";
import { mapDbError } from "@/server/http/errors";
import {
  customerLedger,
  listPayments,
  recordPayment,
  toPaymentDto,
} from "@/server/services/payments";

const U = (n: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const base = {
  bookingId: U(1),
  customerId: U(2),
  amount: 1250.5,
  paymentTypeId: U(3),
  paymentModeId: U(4),
  txnRef: "SBIN0123456789AB",
  paymentDate: "2026-10-05",
  idempotencyKey: U(5),
};

describe("money validation (NUMERIC(14,2): exact, never rounded)", () => {
  it("accepts plain decimals up to 12 integer digits and 2 decimals", () => {
    for (const ok of ["0.01", "1", "100.5", "1250.50", "999999999999.99"])
      expect(isValidMoneyText(ok), ok).toBe(true);
  });
  it("rejects anything else: zero-width, signs, exponents, extra decimals, too many digits, separators", () => {
    for (const bad of [
      "",
      "0.001",
      "10.999",
      "-1",
      "+1",
      "1e3",
      "1,000",
      " 1",
      "1 ",
      "1.",
      ".5",
      "1000000000000",
      "abc",
      "1_0",
    ])
      expect(isValidMoneyText(bad), bad).toBe(false);
  });
  it("numbers: positive, finite, max NUMERIC(14,2), at most 2 decimals, no exponent form", () => {
    expect(MAX_PAYMENT_AMOUNT).toBe(999_999_999_999.99);
    for (const ok of [0.01, 1, 1250.5, 999_999_999_999.99])
      expect(isValidMoneyNumber(ok), String(ok)).toBe(true);
    for (const bad of [0, -1, 100.005, 0.001, 1e21, 1e-7, NaN, Infinity, 1_000_000_000_000, 10.999])
      expect(isValidMoneyNumber(bad), String(bad)).toBe(false);
  });
});

describe("payment input schema", () => {
  it("accepts a complete valid payment and an absent / null transaction reference", () => {
    expect(paymentCreateSchema.safeParse(base).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...base, txnRef: null }).success).toBe(true);
    const { txnRef: _t, ...noRef } = base;
    void _t;
    expect(paymentCreateSchema.safeParse(noRef).success).toBe(true);
  });
  it("rejects zero, negative, more than 2 decimals and non-numbers", () => {
    for (const amount of [0, -5, 0.001, 100.005, "100", null, undefined])
      expect(paymentCreateSchema.safeParse({ ...base, amount }).success, String(amount)).toBe(
        false,
      );
  });
  it("requires UUID ids, a valid date and a request key", () => {
    for (const patch of [
      { bookingId: "x" },
      { customerId: "x" },
      { paymentTypeId: "x" },
      { paymentModeId: "x" },
      { idempotencyKey: "x" },
      { paymentDate: "05/10/2026" },
      { paymentDate: undefined },
      { idempotencyKey: undefined },
    ])
      expect(
        paymentCreateSchema.safeParse({ ...base, ...patch }).success,
        JSON.stringify(patch),
      ).toBe(false);
  });
  it("does not let a client smuggle status / source / collector / balance fields", () => {
    const r = paymentCreateSchema.parse({
      ...base,
      source: "gateway",
      collectedBy: U(9),
      status: "success",
      balance: 1,
      receiptNo: "R-1",
    });
    expect(Object.keys(r).sort()).toEqual(
      [
        "amount",
        "bookingId",
        "customerId",
        "idempotencyKey",
        "paymentDate",
        "paymentModeId",
        "paymentTypeId",
        "txnRef",
      ].sort(),
    );
  });
  it("list query validates filters and defaults the page", () => {
    expect(paymentListQuerySchema.parse({})).toEqual({ page: 1 });
    expect(paymentListQuerySchema.safeParse({ project: "nope" }).success).toBe(false);
    expect(paymentListQuerySchema.safeParse({ from: "2026/10/01" }).success).toBe(false);
  });
});

describe("display helpers (display only)", () => {
  it("formats rupees with Indian grouping and two decimals", () => {
    expect(formatRupees(100000.5)).toBe("₹1,00,000.50");
    expect(formatRupees(0.1)).toBe("₹0.10");
    expect(formatRupees(12345678.9)).toBe("₹1,23,45,678.90");
  });
  it("shows a stored calendar day without timezone drift", () => {
    expect(formatDay("2026-10-05")).toBe("05 Oct 2026");
    expect(formatDay("2026-01-01")).toBe("01 Jan 2026");
  });
  it("todayIst is the India calendar day", () => {
    expect(todayIst(new Date("2026-10-04T20:00:00Z"))).toBe("2026-10-05"); // 01:30 IST next day
    expect(todayIst(new Date("2026-10-04T10:00:00Z"))).toBe("2026-10-04");
  });
});

describe("error mapping for the payment function", () => {
  it("maps database refusals to safe, correct HTTP statuses", () => {
    expect(
      mapDbError({ message: "SIGNATURE_FORBIDDEN: not allowed to record payments" })?.status,
    ).toBe(403);
    expect(mapDbError({ message: "SIGNATURE_NOT_FOUND: booking not found" })?.status).toBe(404);
    expect(
      mapDbError({ message: "SIGNATURE_INVALID: the amount must be greater than zero" })?.status,
    ).toBe(422);
    expect(
      mapDbError({
        message: "SIGNATURE_CONFLICT: this request key was already used for a different payment",
      })?.status,
    ).toBe(409);
    expect(
      mapDbError({
        message:
          "SIGNATURE_INVALID: financial records cannot be changed or removed (corrections are made by reversal entries)",
        code: "42501",
      })?.status,
    ).toBe(422);
  });
  it("turns an idempotency-index violation into a conflict, not a 500", () => {
    expect(
      mapDbError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "payments_idempotency_idx"',
      })?.status,
    ).toBe(409);
  });
});

describe("payment service", () => {
  it("calls ONLY the database function — one RPC carrying every field — and reports replays", async () => {
    const rpc = vi.fn(async () => ({ data: { id: U(7), replayed: true }, error: null }));
    const r = await recordPayment({ rpc } as never, { ...base, txnRef: undefined });
    expect(r).toEqual({ id: U(7), replayed: true, receiptId: null, receiptNo: null }); // a replay carries the existing receipt, if any
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("rpc_record_payment", {
      p_booking_id: U(1),
      p_customer_id: U(2),
      p_amount: 1250.5,
      p_payment_type_id: U(3),
      p_payment_mode_id: U(4),
      p_txn_ref: null,
      p_payment_date: "2026-10-05",
      p_idempotency_key: U(5),
      p_instalment_id: null, // no EMI allocation unless the caller names an instalment
    });
  });
  it("propagates a database refusal unchanged (no client-side partial writes exist)", async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: { message: "SIGNATURE_INVALID: the amount can have at most 2 decimal places" },
    }));
    await expect(recordPayment({ rpc } as never, base)).rejects.toMatchObject({
      message: expect.stringContaining("2 decimal"),
    });
  });
  it("never writes through table builders (no insert / update / delete on any table)", async () => {
    const calls: string[] = [];
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) => ok({ data: [], count: 0, error: null });
          if (prop === "maybeSingle")
            return () => Promise.resolve({ data: { id: U(1), name: "C" }, error: null });
          return (...a: unknown[]) => {
            calls.push(prop);
            void a;
            return self;
          };
        },
      },
    );
    const db = { from: () => self } as never;
    await listPayments(db, { page: 1 });
    await customerLedger(db, U(1));
    expect(calls.filter((c) => ["insert", "update", "delete", "upsert"].includes(c))).toEqual([]);
  });
  it("filters payments by customer name through an INNER embed, so non-matching rows are excluded (not returned with a null customer)", async () => {
    const selects: string[] = [];
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) => ok({ data: [], count: 0, error: null });
          return (...a: unknown[]) => {
            if (prop === "select") selects.push(String(a[0]));
            return self;
          };
        },
      },
    );
    await listPayments({ from: () => self } as never, { q: "Asha", page: 1 });
    expect(selects[0]).toContain("bookings!inner(customers!inner(name)");
  });
  it("paginates the customer ledger with a date range and reports the total (no silent 500-row cap)", async () => {
    const ranges: unknown[][] = [];
    const gte: unknown[][] = [];
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) => ok({ data: [], count: 230, error: null });
          if (prop === "maybeSingle")
            return () => Promise.resolve({ data: { id: U(1), name: "C" }, error: null });
          return (...a: unknown[]) => {
            if (prop === "range") ranges.push(a);
            if (prop === "gte") gte.push(a);
            return self;
          };
        },
      },
    );
    const r = await customerLedger({ from: () => self } as never, U(1), {
      page: 3,
      from: "2026-01-01",
    });
    expect(ranges[0]).toEqual([200, 299]);
    expect(gte[0]).toEqual(["posted_at", "2026-01-01"]);
    expect(r).toMatchObject({ page: 3, pageSize: 100, total: 230 });
  });
  it("maps a row to the view model and tolerates hidden relations", () => {
    const v = toPaymentDto({
      id: U(1),
      booking_id: U(2),
      customer_id: U(3),
      amount: 10.5,
      txn_ref: null,
      payment_date: "2026-10-05",
      source: "manual",
      created_at: "2026-10-05T00:00:00Z",
      payment_type: null,
      payment_mode: { label: "M" },
      customers: null,
      bookings: { plots: { plot_no: "A-1", project_id: U(4), projects: { name: "Eco" } } },
    });
    expect(v).toMatchObject({
      customerName: null,
      paymentTypeLabel: null,
      paymentModeLabel: "M",
      plotNo: "A-1",
      projectName: "Eco",
      source: "manual",
    });
  });
});
