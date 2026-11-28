import { describe, expect, it } from "vitest";
import { customerFormValid, customerPayload, type CustomerFormState } from "@/lib/customer-form";
import {
  FACING_OPTIONS,
  FACING_OTHER,
  facingFromState,
  facingToState,
  PLOT_MONEY_LIMITS,
  plotMoneyError,
} from "@/lib/plot-facing";
import { customerSchema, plotSchema } from "@/lib/schemas";
import { sanitizeMoney } from "@/lib/validators";

const base: CustomerFormState = {
  name: "Asha Verma",
  phone: "",
  email: "",
  address: "",
  gst: "",
  aadhaar: "",
  pan: "",
  sourceId: "00000000-0000-4000-8000-000000000001",
};

describe("customer form (client mirrors customerSchema)", () => {
  it.each([
    ["Asha Verma", true],
    ["  D'Souza-Rao  ", true],
    ["A", false],
    ["Asha 2", false],
    ["Asha@Verma", false],
    ["", false],
  ])("name %j valid=%s, same as the server", (name, ok) => {
    const v = { ...base, name };
    expect(customerFormValid(v, true)).toBe(ok);
    expect(customerSchema.safeParse(customerPayload(v)).success).toBe(ok);
  });

  it("source is required unless the existing customer had none", () => {
    expect(customerFormValid({ ...base, sourceId: "" }, true)).toBe(false);
    expect(customerFormValid({ ...base, sourceId: "" }, false)).toBe(true);
  });

  it("optional identity fields must be valid when given", () => {
    expect(customerFormValid({ ...base, phone: "5123456789" }, true)).toBe(false);
    expect(customerFormValid({ ...base, pan: "ABCDE1234F", aadhaar: "2341 2341 2346" }, true)).toBe(true);
    expect(customerFormValid({ ...base, address: "x".repeat(501) }, true)).toBe(false);
  });

  it("payload normalises the name and sends empty fields as null; the server accepts it", () => {
    const body = customerPayload({ ...base, name: "  Asha   Verma ", address: " 12 MG Road\nDhanbad " });
    expect(body).toMatchObject({ name: "Asha Verma", phone: null, email: null, address: "12 MG Road\nDhanbad" });
    expect(customerSchema.safeParse(body).success).toBe(true);
  });
});

describe("plot facing picker", () => {
  it("offers the eight directions", () => {
    expect(FACING_OPTIONS).toHaveLength(8);
  });
  it("round-trips a listed value (case-insensitive) and keeps legacy text as Other", () => {
    expect(facingToState("East")).toEqual({ choice: "East", other: "" });
    expect(facingToState("north-east")).toEqual({ choice: "North-East", other: "" });
    expect(facingToState("Park facing")).toEqual({ choice: FACING_OTHER, other: "Park facing" });
    expect(facingToState(null)).toEqual({ choice: "", other: "" });
    expect(facingFromState(facingToState("Park facing"))).toBe("Park facing");
    expect(facingFromState({ choice: "South-West", other: "ignored" })).toBe("South-West");
    expect(facingFromState({ choice: FACING_OTHER, other: "   " })).toBeNull();
    expect(facingFromState({ choice: "", other: "" })).toBeNull();
  });
});

describe("plot money inputs (shared sanitiser + plotSchema limits)", () => {
  it("sanitises with the per-field integer digit caps", () => {
    expect(sanitizeMoney("1,23,456.789", PLOT_MONEY_LIMITS.rate)).toBe("123456.78");
    expect(sanitizeMoney("123456789012345", PLOT_MONEY_LIMITS.area)).toBe("1234567890");
    expect(sanitizeMoney("-5e3", PLOT_MONEY_LIMITS.premium)).toBe("53");
  });
  it("area must be above 0; rate / premium may be 0", () => {
    expect(plotMoneyError("area", "0")).not.toBeNull();
    expect(plotMoneyError("area", "1200.5")).toBeNull();
    expect(plotMoneyError("rate", "0")).toBeNull();
    expect(plotMoneyError("premium", "")).toBeNull();
  });
  it("whatever the client accepts, the server accepts", () => {
    const body = { plotNo: "A-1", area: Number("9999999999.99"), rate: 0, premium: Number("999999999999.99"), facing: "East" };
    expect(plotMoneyError("area", "9999999999.99")).toBeNull();
    expect(plotSchema.safeParse(body).success).toBe(true);
  });
});
