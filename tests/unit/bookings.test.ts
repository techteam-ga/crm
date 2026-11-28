// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { BOOKING_PANELS, displayStatusOf, PAYMENT_PLANS } from "@/lib/bookings";
import { bookingConfirmSchema, bookingListQuerySchema, bookingReserveSchema } from "@/lib/schemas";
import { mapDbError } from "@/server/http/errors";
import {
  availablePlots,
  confirmBooking,
  listBookings,
  releaseReservation,
  reservePlot,
  toBookingDto,
} from "@/server/services/bookings";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

describe("booking definitions (FR-BKG-004, 002)", () => {
  it("has exactly the two SRS payment plans", () => {
    expect([...PAYMENT_PLANS]).toEqual(["emi", "full"]);
  });
  it("derives Expired from the period, never from a stored status", () => {
    const now = new Date("2026-10-10T10:00:00Z");
    expect(displayStatusOf("reserved", "2026-10-10T10:00:01Z", now)).toBe("reserved");
    expect(displayStatusOf("reserved", "2026-10-10T10:00:00Z", now)).toBe("expired");
    expect(displayStatusOf("reserved", "2026-10-01T00:00:00Z", now)).toBe("expired");
    expect(displayStatusOf("booked", "2026-10-01T00:00:00Z", now)).toBe("booked");
    expect(displayStatusOf("released", "2026-10-01T00:00:00Z", now)).toBe("released");
  });
  it("is visible to admin, advisor and investor panels only (customer portal is Week 5)", () => {
    expect([...BOOKING_PANELS]).toEqual(["admin", "advisor", "investor"]);
  });
});

describe("booking input validation (server-side zod)", () => {
  it("reserve needs two UUIDs", () => {
    expect(bookingReserveSchema.safeParse({ plotId: U1, customerId: U2 }).success).toBe(true);
    expect(bookingReserveSchema.safeParse({ plotId: "x", customerId: U2 }).success).toBe(false);
    expect(bookingReserveSchema.safeParse({ plotId: U1 }).success).toBe(false);
  });
  it("confirm: rate and discount are zero-or-more with at most 2 decimals; plan is EMI or Full", () => {
    const ok = { rate: 2500.5, discount: 0, paymentPlan: "emi" };
    expect(bookingConfirmSchema.safeParse(ok).success).toBe(true);
    expect(bookingConfirmSchema.safeParse({ ...ok, paymentPlan: "full" }).success).toBe(true);
    expect(bookingConfirmSchema.safeParse({ ...ok, rate: -1 }).success).toBe(false);
    expect(bookingConfirmSchema.safeParse({ ...ok, discount: -0.01 }).success).toBe(false);
    expect(bookingConfirmSchema.safeParse({ ...ok, rate: 1.005 }).success).toBe(false);
    expect(bookingConfirmSchema.safeParse({ ...ok, rate: "100" }).success).toBe(false);
    expect(bookingConfirmSchema.safeParse({ ...ok, paymentPlan: "cash" }).success).toBe(false);
    expect(bookingConfirmSchema.safeParse({ rate: 1, discount: 1 }).success).toBe(false);
  });
  it("confirm cannot smuggle status / plot / customer fields into the service", () => {
    const r = bookingConfirmSchema.parse({
      rate: 1,
      discount: 0,
      paymentPlan: "emi",
      status: "booked",
      plotId: U1,
    });
    expect(Object.keys(r).sort()).toEqual(["discount", "paymentPlan", "rate"]);
  });
  it("list query validates filters and defaults the page", () => {
    expect(bookingListQuerySchema.parse({})).toEqual({ page: 1 });
    expect(
      bookingListQuerySchema.safeParse({ status: "expired", from: "2026-10-01", to: "2026-10-31" })
        .success,
    ).toBe(true);
    expect(bookingListQuerySchema.safeParse({ status: "sold" }).success).toBe(false);
    expect(bookingListQuerySchema.safeParse({ from: "01/10/2026" }).success).toBe(false);
    expect(bookingListQuerySchema.safeParse({ project: "nope" }).success).toBe(false);
  });
});

describe("error mapping for the booking functions", () => {
  it("maps SIGNATURE_CONFLICT to 409 and keeps the safe message", () => {
    const e = mapDbError({
      message: "SIGNATURE_CONFLICT: this plot is not available (it is reserved)",
    });
    expect([e?.status, e?.code]).toEqual([409, "CONFLICT"]);
    expect(e?.message).toMatch(/not available/);
  });
  it("maps forbidden / not found / invalid", () => {
    expect(mapDbError({ message: "SIGNATURE_FORBIDDEN: x" })?.status).toBe(403);
    expect(mapDbError({ message: "SIGNATURE_NOT_FOUND: customer not found" })?.status).toBe(404);
    expect(mapDbError({ message: "SIGNATURE_INVALID: choose EMI or Full Payment" })?.status).toBe(
      422,
    );
  });
  it("turns a unique-index violation on the active-booking index into a conflict, not a 500", () => {
    const e = mapDbError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "bookings_one_active_per_plot"',
    });
    expect(e?.status).toBe(409);
  });
});

function rpcDb(result: { data?: unknown; error?: { message: string } | null }) {
  const rpc = vi.fn(async () => ({ data: result.data ?? null, error: result.error ?? null }));
  return { db: { rpc } as never, rpc };
}

describe("booking service", () => {
  it("calls ONLY the database functions with the validated arguments (no direct table writes)", async () => {
    const a = rpcDb({ data: U1 });
    expect(await reservePlot(a.db, { plotId: U1, customerId: U2 })).toEqual({ id: U1 });
    expect(a.rpc).toHaveBeenCalledWith("rpc_reserve_plot", {
      p_plot_id: U1,
      p_customer_id: U2,
      p_associate_id: null, // no seller given: the database decides (an Advisor sells as himself)
    });
    const b = rpcDb({});
    await confirmBooking(b.db, U1, { rate: 10, discount: 1, paymentPlan: "full" });
    expect(b.rpc).toHaveBeenCalledWith("rpc_confirm_booking", {
      p_booking_id: U1,
      p_rate: 10,
      p_discount: 1,
      p_plan: "full",
    });
    const c = rpcDb({});
    await releaseReservation(c.db, U1);
    expect(c.rpc).toHaveBeenCalledWith("rpc_release_reservation", { p_booking_id: U1 });
  });
  it("propagates a database refusal unchanged so the route maps it", async () => {
    const { db } = rpcDb({
      error: { message: "SIGNATURE_CONFLICT: this plot is not available (it is booked)" },
    });
    await expect(reservePlot(db, { plotId: U1, customerId: U2 })).rejects.toMatchObject({
      message: expect.stringContaining("not available"),
    });
  });
  it("maps a row to the view model, deriving Expired and tolerating a hidden customer / plot", () => {
    const now = new Date("2026-10-10T10:00:00Z");
    const row = {
      id: U1,
      status: "reserved",
      plot_id: U2,
      customer_id: U1,
      rate: null,
      discount: null,
      payment_plan: null,
      reserved_at: "2026-10-01T00:00:00Z",
      reserved_until: "2026-10-03T00:00:00Z",
      booked_at: null,
      released_at: null,
      cancelled_at: null,
      plots: {
        plot_no: "A-1",
        status: "reserved",
        project_id: U1,
        projects: { name: "Eco Vista" },
      },
      customers: null,
      completed_at: null,
      associate_id: null,
      associates: null,
    };
    const v = toBookingDto(row, now);
    expect(v).toMatchObject({
      displayStatus: "expired",
      plotNo: "A-1",
      projectName: "Eco Vista",
      customerName: null,
    });
    expect(toBookingDto({ ...row, plots: null }, now)).toMatchObject({
      plotNo: "—",
      projectName: null,
    });
  });
  it("list: reservations view, status filter and IST day bounds are sent to the query", async () => {
    const calls: [string, unknown[]][] = [];
    const chain: Record<string, unknown> = {};
    const self = new Proxy(chain, {
      get(_t, prop: string) {
        if (prop === "range") return () => Promise.resolve({ data: [], count: 0, error: null });
        return (...args: unknown[]) => {
          calls.push([prop, args]);
          return self;
        };
      },
    });
    const now = new Date("2026-10-10T10:00:00Z");
    const r = await listBookings(
      { from: () => self } as never,
      { view: "reservations", status: "expired", from: "2026-10-01", to: "2026-10-31", page: 1 },
      now,
    );
    expect(r).toMatchObject({ bookings: [], total: 0, page: 1, pageSize: 25 });
    const has = (op: string, ...args: unknown[]) =>
      calls.some(([o, a]) => o === op && JSON.stringify(a) === JSON.stringify(args));
    expect(has("eq", "status", "reserved")).toBe(true);
    expect(has("lte", "reserved_until", now.toISOString())).toBe(true);
    expect(has("gte", "reserved_at", "2026-10-01T00:00:00+05:30")).toBe(true);
    expect(has("lt", "reserved_at", new Date("2026-10-31T18:30:00.000Z").toISOString())).toBe(true);
  });
  it("availablePlots returns only the project's Available plots in natural order", async () => {
    const seen: [string, unknown[]][] = [];
    const rows = [
      {
        id: "p10",
        plot_no: "10",
        size: null,
        area: null,
        rate: 1,
        facing: null,
        is_corner: false,
        premium: null,
      },
      {
        id: "p2",
        plot_no: "2",
        size: null,
        area: null,
        rate: 1,
        facing: null,
        is_corner: false,
        premium: null,
      },
    ];
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) => ok({ data: rows, error: null });
          return (...a: unknown[]) => {
            seen.push([prop, a]);
            return self;
          };
        },
      },
    );
    const out = await availablePlots({ from: () => self } as never, U1);
    expect(out.map((p) => p.plotNo)).toEqual(["2", "10"]);
    expect(seen.some(([o, a]) => o === "eq" && a[0] === "status" && a[1] === "available")).toBe(
      true,
    );
  });
});
