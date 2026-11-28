import { describe, expect, it } from "vitest";
import {
  collectStatusOf,
  summarize,
  type CollectRow,
} from "@/lib/payment-collect";
import {
  associateCreateSchema,
  associateJoinSchema,
  createUserSchema,
  customerSchema,
  customerUpdateSchema,
  dobField,
  expenseCreateSchema,
  investmentCreateSchema,
  nameField,
  nomineeSchema,
  onboardingCompleteSchema,
  optName,
  pastOrTodayDate,
  paymentCollectQuerySchema,
  paymentCreateSchema,
  payoutPaidSchema,
  placeField,
  refundPaymentSchema,
  sponsorCodeParamSchema,
} from "@/lib/schemas";
import {
  MAX_MONEY,
  fieldError,
  isAdult,
  isNotFuture,
  isOnOrAfterMinYear,
  isRealIsoDate,
  isValidAadhaar,
  isValidBankAccount,
  isValidBankRef,
  isValidEmail,
  isValidGstin,
  isValidIfsc,
  isValidMobile,
  isValidMoneyInput,
  isValidName,
  isValidPan,
  isValidPlace,
  isValidSponsorCode,
  isValidUtr,
  maskAadhaar,
  normalizeMobile,
  sanitize,
  sanitizeMoney,
  todayIst,
} from "@/lib/validators";

const U = "11111111-1111-4111-8111-111111111111";

describe("mobile (exactly 10 digits, starts 6-9)", () => {
  it.each(["9876543210", "6000000000", "+91 98765 43210", "09876543210", "91-9876543210"])(
    "accepts %s",
    (m) => expect(isValidMobile(m)).toBe(true),
  );
  it.each(["987654321", "98765432101", "5876543210", "98765abcde", "", "1234567890", "+1 9876543210"])(
    "rejects %s",
    (m) => expect(isValidMobile(m)).toBe(false),
  );
  it("normalises +91 / 0 prefixes", () => {
    expect(normalizeMobile("+91 98765-43210")).toBe("9876543210");
    expect(normalizeMobile("09876543210")).toBe("9876543210");
  });
  it("the input sanitiser keeps only 10 digits", () => {
    expect(sanitize("mobile", "98a76-54 3210999")).toBe("9876543210");
    // a pasted number with its prefix keeps the real number
    expect(sanitize("mobile", "+91 98765-43210")).toBe("9876543210");
    expect(sanitize("mobile", "098765 43210")).toBe("9876543210");
  });
});

describe("Aadhaar (12 digits, first 2-9, Verhoeff)", () => {
  it.each(["234123412346", "4987 6543 2102", "567890123458"])("accepts %s", (a) =>
    expect(isValidAadhaar(a)).toBe(true),
  );
  it.each(["234123412345", "123412341234", "23412341234", "2341234123467", "abcd12341234", ""])(
    "rejects %s",
    (a) => expect(isValidAadhaar(a)).toBe(false),
  );
  it("groups while typing and masks for display", () => {
    expect(sanitize("aadhaar", "2341x2341-2346")).toBe("2341 2341 2346");
    expect(maskAadhaar("234123412346")).toBe("XXXX XXXX 2346");
  });
});

describe("PAN / GSTIN", () => {
  it("PAN: AAAAA9999A", () => {
    expect(isValidPan("ABCDE1234F")).toBe(true);
    expect(isValidPan("abcde1234f")).toBe(true);
    for (const bad of ["ABCD1234F", "ABCDE12345", "12345ABCDE", "ABCDE1234", ""])
      expect(isValidPan(bad)).toBe(false);
    expect(sanitize("pan", "abc de-1234f99")).toBe("ABCDE1234F");
  });
  it("GSTIN: format + state code + check character", () => {
    expect(isValidGstin("27ABCDE1234F1Z0")).toBe(true);
    expect(isValidGstin("29aaacr5055k1z3")).toBe(true);
    expect(isValidGstin("27ABCDE1234F1Z5")).toBe(false); // wrong check character
    expect(isValidGstin("40ABCDE1234F1Z0")).toBe(false); // no such state
    expect(isValidGstin("27ABCDE1234F1A0")).toBe(false); // 14th char must be Z
    expect(isValidGstin("GST123")).toBe(false);
  });
});

describe("UTR / bank reference / email", () => {
  it.each(["123456789012", "SBIN0123456789AB", "HDFCR52024112112345678", "utr123456789"])(
    "UTR accepts %s",
    (u) => expect(isValidUtr(u)).toBe(true),
  );
  it.each(["12345", "UTR-12345678901", "ABC 123456789012", "!@#$%^&*()12", "A".repeat(23), "hello world", "ANYTHINGYOULIKE", "SCRIPTALERT1SCRIPT", "A".repeat(22), "000000000000", "ABCDEFGH1234"])(
    "UTR rejects %s",
    (u) => expect(isValidUtr(u)).toBe(false),
  );
  it("UTR sanitiser strips symbols / spaces and upper-cases", () => {
    expect(sanitize("utr", "utr-1234 5678 9012!")).toBe("UTR123456789012");
  });
  it("bank reference allows cheque numbers, / and -", () => {
    expect(isValidBankRef("123456")).toBe(true);
    expect(isValidBankRef("NEFT/2026-11/0001")).toBe(true);
    expect(isValidBankRef("12345")).toBe(false);
    expect(isValidBankRef("ref with spaces")).toBe(false);
  });
  it("email needs a domain with a TLD", () => {
    expect(isValidEmail("a.b@example.co.in")).toBe(true);
    for (const bad of ["a@b", "plain", "a @b.com", "@x.com"]) expect(isValidEmail(bad)).toBe(false);
  });
  it.each(["asha@example.com", "first.last+tag@sub.example.in", "o'neil@x.org", " A.B@Example.COM "])(
    "email accepts %s",
    (e) => expect(isValidEmail(e)).toBe(true),
  );
  it.each([
    ".asha@example.com",
    "asha.@example.com",
    "as..ha@example.com",
    "asha@example.c",
    "asha@example.c0m",
    "asha@example..com",
    "asha@.example.com",
    "asha@example.com.",
    "a@b@c.com",
    `${"a".repeat(250)}@x.com`,
  ])("email rejects %s", (e) => expect(isValidEmail(e)).toBe(false));
  it("fieldError: empty optional is fine, empty required is not", () => {
    expect(fieldError("mobile", "")).toBeNull();
    expect(fieldError("mobile", "", true)).toBe("Required");
    expect(fieldError("pan", "BAD")).toMatch(/PAN/);
  });
});

describe("server schemas enforce the same rules (422 field errors)", () => {
  const errs = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
    r.success ? [] : r.error!.issues.map((i) => i.path.join("."));

  it("customer: phone / email / gst / aadhaar / pan", () => {
    const ok = customerSchema.safeParse({
      name: "Asha",
      phone: "+91 9876543210",
      email: "ASHA@Example.com",
      gst: "27abcde1234f1z0",
      aadhaar: "2341 2341 2346",
      pan: "abcde1234f",
      sourceId: U,
    });
    expect(ok.success).toBe(true);
    expect(ok.data).toMatchObject({
      phone: "9876543210",
      email: "asha@example.com",
      gst: "27ABCDE1234F1Z0",
      aadhaar: "234123412346",
      pan: "ABCDE1234F",
    });
    const bad = customerSchema.safeParse({
      name: "Asha",
      phone: "12345",
      email: "nope",
      gst: "X",
      aadhaar: "1111",
      pan: "ZZ",
      sourceId: U,
    });
    expect(errs(bad).sort()).toEqual(["aadhaar", "email", "gst", "pan", "phone"]);
  });
  it("customer source: required on the Customers screen, optional from the Add Associate booking section", () => {
    expect(errs(customerSchema.safeParse({ name: "Xi" }))).toEqual(["sourceId"]);
    expect(customerSchema.safeParse({ name: "Xi", origin: "associate_booking", associateId: U }).success).toBe(
      true,
    );
    expect(customerUpdateSchema.safeParse({ phone: "9876543210" }).success).toBe(true);
    expect(customerUpdateSchema.safeParse({ phone: "98765" }).success).toBe(false);
  });
  it("nominee phone is a 10-digit mobile", () => {
    expect(nomineeSchema.safeParse({ name: "Nina", phone: "9876543210" }).success).toBe(true);
    expect(nomineeSchema.safeParse({ name: "Nina", phone: "phone" }).success).toBe(false);
  });
  it("associate: profession from the fixed list, aadhaar, pan, gstin, mobile", () => {
    const base = { fullName: "Anil", rankId: U, joiningDate: "2026-11-01", idempotencyKey: U };
    expect(
      associateCreateSchema.safeParse({
        ...base,
        profession: "Business",
        aadhaar: "498765432102",
        pan: "ABCDE1234F",
        gst: "27ABCDE1234F1Z0",
        mobile: "9876543210",
      }).success,
    ).toBe(true);
    expect(errs(associateCreateSchema.safeParse({ ...base, profession: "Astronaut" }))).toEqual([
      "profession",
    ]);
    expect(errs(associateCreateSchema.safeParse({ ...base, mobile: "98765432100" }))).toEqual([
      "mobile",
    ]);
    expect(errs(associateCreateSchema.safeParse({ ...base, gst: "12345" }))).toEqual(["gst"]);
  });
  it("payment UTR: optional, but must be 12-22 letters / digits", () => {
    const p = {
      bookingId: U,
      customerId: U,
      amount: 100,
      paymentTypeId: U,
      paymentModeId: U,
      paymentDate: "2026-11-21",
      idempotencyKey: U,
    };
    expect(paymentCreateSchema.safeParse({ ...p, txnRef: null }).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...p, txnRef: "" }).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...p, txnRef: "sbin0123456789ab" }).data?.txnRef).toBe(
      "SBIN0123456789AB",
    );
    for (const bad of ["anything goes!", "123", "UTR 1234 5678 9012", "<script>alert(1)</script>"])
      expect(errs(paymentCreateSchema.safeParse({ ...p, txnRef: bad }))).toEqual(["txnRef"]);
  });
  it("payout / refund references use the bank-reference format", () => {
    expect(payoutPaidSchema.safeParse({ paidOn: "2026-11-01", reference: "CHQ/000123" }).success).toBe(true);
    expect(payoutPaidSchema.safeParse({ paidOn: "2026-11-01", reference: "x" }).success).toBe(false);
    expect(
      refundPaymentSchema.safeParse({ amount: 10, paidOn: "2026-11-01", reference: "?? bad ??", idempotencyKey: U })
        .success,
    ).toBe(false);
  });
  it("payment collect query", () => {
    expect(paymentCollectQuerySchema.parse({ status: "overdue" })).toEqual({ status: "overdue", page: 1 });
    expect(paymentCollectQuerySchema.safeParse({ status: "lost" }).success).toBe(false);
  });
});

describe("person names / places (PLACEHOLDER rule)", () => {
  it.each(["Asha", "Asha Rani", "Dr. A. K. Sharma", "D'Souza", "D’Souza", "Mary-Jane O'Neil", "राम कुमार", "Zoë Ångström", "Li"])(
    "name accepts %s",
    (n) => expect(isValidName(n)).toBe(true),
  );
  it.each(["", " ", "A", "Asha1", "Asha@Home", "Asha 😀", "...", "-- '", "Asha_Rani", "A".repeat(121), "<script>"])(
    "name rejects %s",
    (n) => expect(isValidName(n)).toBe(false),
  );
  it("name schema trims and collapses whitespace, one message per failure", () => {
    expect(nameField.parse("  Asha    Rani ")).toBe("Asha Rani");
    const r = nameField.safeParse("A");
    expect(r.success).toBe(false);
    expect(r.error!.issues).toHaveLength(1);
    expect(nameField.safeParse("").error!.issues[0]!.message).toBe("Required");
    expect(nameField.safeParse("Asha2").error!.issues[0]!.message).toMatch(/letters only/);
    expect(optName.parse("")).toBeNull();
    expect(optName.parse(null)).toBeNull();
    expect(optName.safeParse("R2D2").success).toBe(false);
  });
  it("name sanitiser strips digits / symbols / emoji but keeps spaces", () => {
    expect(sanitize("name", "  Asha1 @Rani😀 ")).toBe("Asha Rani ");
    expect(sanitize("name", "O'Neil-Smith Jr.")).toBe("O'Neil-Smith Jr.");
    expect(sanitize("name", "x".repeat(200))).toHaveLength(120);
  });
  it("place: 2-80 letters", () => {
    expect(isValidPlace("Navi Mumbai")).toBe(true);
    expect(isValidPlace("Port Blair")).toBe(true);
    expect(isValidPlace("Sector 21")).toBe(false);
    expect(isValidPlace("A".repeat(81))).toBe(false);
    expect(placeField.safeParse("Pune").success).toBe(true);
    expect(sanitize("place", "Pune-411001")).toBe("Pune-");
  });
  it("schemas apply the name rule (customer, user, join, investor, onboarding)", () => {
    expect(customerSchema.safeParse({ name: "Asha 2", sourceId: U }).success).toBe(false);
    expect(createUserSchema.safeParse({ userId: "asha.k", fullName: "Asha K", roleId: U }).success).toBe(true);
    expect(createUserSchema.safeParse({ userId: "asha.k", fullName: "Asha#", roleId: U }).success).toBe(false);
    expect(
      investmentCreateSchema.safeParse({ fullName: "Inv3stor", amount: 10, idempotencyKey: U }).success,
    ).toBe(false);
  });
});

describe("IFSC / bank account / Sponsor Code", () => {
  it("IFSC: 4 letters + 0 + 6 alphanumerics", () => {
    for (const ok of ["HDFC0001234", "sbin0ABC123"]) expect(isValidIfsc(ok)).toBe(true);
    for (const bad of ["HDFC1001234", "HDF00001234", "HDFC000123", "HDFC00012345", ""]) expect(isValidIfsc(bad)).toBe(false);
    expect(sanitize("ifsc", "hdfc-0001234xyz")).toBe("HDFC0001234");
  });
  it("bank account: 6-20 digits (spaces tolerated)", () => {
    expect(isValidBankAccount("123456")).toBe(true);
    expect(isValidBankAccount("1234 5678 9012")).toBe(true);
    expect(isValidBankAccount("12345")).toBe(false);
    expect(isValidBankAccount("1".repeat(21))).toBe(false);
    expect(isValidBankAccount("12345A")).toBe(false);
  });
  it("Sponsor Code: SP- + 8 hex", () => {
    expect(isValidSponsorCode("SP-1A2B3C4D")).toBe(true);
    expect(isValidSponsorCode("sp-1a2b3c4d")).toBe(true);
    for (const bad of ["SP-1A2B3C4", "SP-1A2B3C4G", "XP-1A2B3C4D", "SP1A2B3C4D"]) expect(isValidSponsorCode(bad)).toBe(false);
    expect(sanitize("sponsorCode", "sp-1a2b 3c4d!!")).toBe("SP-1A2B3C4D");
    expect(sponsorCodeParamSchema.parse(" sp-1a2b3c4d ")).toBe("SP-1A2B3C4D");
    expect(investmentCreateSchema.parse({ fullName: "Ravi", amount: 10, sponsorCode: "", idempotencyKey: U }).sponsorCode).toBeNull();
  });
  it("onboarding: IFSC / account / holder / nominee / city / fee reference", () => {
    const base = {
      addressLine: "12 MG Road",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411001",
      pan: "ABCDE1234F",
      aadhaar: "234123412346",
      bankAccountHolder: "Asha Rani",
      bankAccountNumber: "1234 5678 90",
      bankIfsc: "hdfc0001234",
      nomineeName: "Ravi Kumar",
    };
    const ok = onboardingCompleteSchema.safeParse({ ...base, feeReference: "", feePaidOn: "2026-01-02" });
    expect(ok.success).toBe(true);
    expect(ok.data).toMatchObject({ bankAccountNumber: "1234567890", bankIfsc: "HDFC0001234", feeReference: null });
    const errs = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
      r.success ? [] : r.error!.issues.map((i) => i.path.join(".")).sort();
    expect(
      errs(
        onboardingCompleteSchema.safeParse({
          ...base,
          city: "Pune 1",
          bankAccountHolder: "A1",
          nomineeName: "",
          bankIfsc: "HDFC1234567",
          feeReference: "ref with spaces",
          feePaidOn: "2999-01-01",
        }),
      ),
    ).toEqual(["bankAccountHolder", "bankIfsc", "city", "feePaidOn", "feeReference", "nomineeName"]);
  });
});

describe("money input", () => {
  it.each([
    ["1,00,000.50", "100000.50"],
    ["₹ 2500", "2500"],
    ["007", "7"],
    ["0", "0"],
    ["00.5", "0.5"],
    [".5", "0.5"],
    ["12.345", "12.34"],
    ["1.2.3", "1.23"],
    ["12.", "12."],
    ["abc", ""],
    ["1234567890123456", "123456789012"],
    ["-50", "50"],
    ["1e5", "15"],
  ])("sanitizeMoney(%s) = %s", (raw, out) => expect(sanitizeMoney(raw)).toBe(out));
  it("respects maxIntDigits / maxDecimals options", () => {
    expect(sanitizeMoney("123456", { maxIntDigits: 3 })).toBe("123");
    expect(sanitizeMoney("12.5", { maxDecimals: 0 })).toBe("12");
  });
  it("isValidMoneyInput", () => {
    for (const ok of ["1", "100.5", "100.55", "999999999999.99", "12."]) expect(isValidMoneyInput(ok)).toBe(true);
    for (const bad of ["0", "0.00", "", "-1", "1.234", "1e5", "1,000", "1000000000000", "abc"])
      expect(isValidMoneyInput(bad)).toBe(false);
    expect(isValidMoneyInput("0", { allowZero: true })).toBe(true);
    expect(MAX_MONEY).toBe(999_999_999_999.99);
    expect(fieldError("money", "0")).toMatch(/above 0/);
    expect(sanitize("money", "₹1,234.567")).toBe("1234.56");
  });
});

describe("date helpers", () => {
  const today = "2026-11-23";
  it("isRealIsoDate", () => {
    expect(isRealIsoDate("2024-02-29")).toBe(true);
    for (const bad of ["2026-02-29", "2026-13-01", "2026-1-1", "31-10-2026", ""]) expect(isRealIsoDate(bad)).toBe(false);
  });
  it("isNotFuture compares with today (India time)", () => {
    expect(isNotFuture("2026-11-23", today)).toBe(true);
    expect(isNotFuture("2026-11-22", today)).toBe(true);
    expect(isNotFuture("2026-11-24", today)).toBe(false);
    expect(isNotFuture("2026-02-30", today)).toBe(false);
    expect(todayIst(new Date("2026-11-22T19:00:00Z"))).toBe("2026-11-23"); // 00:30 IST next day
  });
  it("isAdult / min year", () => {
    expect(isAdult("2008-11-23", 18, today)).toBe(true);
    expect(isAdult("2008-11-24", 18, today)).toBe(false);
    expect(isAdult("2008-02-29", 18, "2026-02-28")).toBe(false);
    expect(isAdult("2008-02-29", 18, "2026-03-01")).toBe(true);
    expect(isOnOrAfterMinYear("1900-01-01")).toBe(true);
    expect(isOnOrAfterMinYear("1899-12-31")).toBe(false);
  });
  it("schemas: pastOrTodayDate and dobField", () => {
    expect(pastOrTodayDate.safeParse(todayIst()).success).toBe(true);
    expect(pastOrTodayDate.safeParse("2999-01-01").success).toBe(false);
    expect(pastOrTodayDate.safeParse("2026-02-30").success).toBe(false);
    expect(dobField.safeParse("1990-05-17").success).toBe(true);
    expect(dobField.safeParse("1899-05-17").success).toBe(false);
    expect(dobField.safeParse("2999-05-17").success).toBe(false);
    expect(dobField.safeParse(todayIst()).success).toBe(false); // under 18
    expect(dobField.safeParse("1990-02-30").success).toBe(false);
  });
  it("past-event dates are applied to payments, expenses, refunds, payouts; EMI due dates are untouched", () => {
    const p = {
      bookingId: U,
      customerId: U,
      amount: 100,
      paymentTypeId: U,
      paymentModeId: U,
      idempotencyKey: U,
    };
    expect(paymentCreateSchema.safeParse({ ...p, paymentDate: todayIst() }).success).toBe(true);
    expect(paymentCreateSchema.safeParse({ ...p, paymentDate: "2999-01-01" }).success).toBe(false);
    expect(
      expenseCreateSchema.safeParse({ projectId: U, expenseHeadId: U, amount: 5, idempotencyKey: U, expenseDate: "2999-01-01" })
        .success,
    ).toBe(false);
    expect(refundPaymentSchema.safeParse({ amount: 10, paidOn: "2999-01-01", idempotencyKey: U }).success).toBe(false);
    expect(payoutPaidSchema.safeParse({ paidOn: "2999-01-01", reference: "CHQ/000123" }).success).toBe(false);
  });
  it("join form: DOB, city / state, sponsor code", () => {
    const j = {
      sponsorCode: "sp-1a2b3c4d",
      fullName: "Asha Rani",
      mobile: "9876543210",
      loginId: "asha.rani",
      password: "x",
      confirmPassword: "x",
    };
    expect(associateJoinSchema.safeParse({ ...j, dateOfBirth: "1990-01-01", city: "", state: null }).success).toBe(true);
    expect(associateJoinSchema.safeParse({ ...j, dateOfBirth: "2020-01-01" }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...j, city: "Pune 411001" }).success).toBe(false);
    expect(associateJoinSchema.safeParse({ ...j, sponsorCode: "SP-XYZ" }).success).toBe(false);
  });
});

describe("payment collect status and totals", () => {
  const row = (o: Partial<CollectRow>): CollectRow => {
    const r = {
      bookingId: "b",
      customerId: "c",
      customerName: "C",
      projectId: "p",
      projectName: "P",
      plotNo: "1",
      paymentPlan: "full" as const,
      totalPrice: 1000,
      totalPaid: 0,
      penaltyTotal: 0,
      outstanding: 1000,
      nextDueDate: null,
      isOverdue: false,
      overdueAmount: 0,
      customerPhone: null,
      customerEmail: null,
      status: "unpaid" as const,
      ...o,
    };
    return { ...r, status: collectStatusOf(r) };
  };
  it("derives the status", () => {
    expect(row({}).status).toBe("unpaid");
    expect(row({ totalPaid: 400, outstanding: 600 }).status).toBe("partial");
    expect(row({ totalPaid: 1000, outstanding: 0 }).status).toBe("paid");
    expect(row({ isOverdue: true, overdueAmount: 300 }).status).toBe("overdue");
    expect(row({ totalPrice: null, outstanding: null }).status).toBe("price_not_set");
  });
  it("sums billed / collected / remaining / overdue in paise and the collection rate", () => {
    const s = summarize([
      row({ totalPrice: 1000.1, totalPaid: 400.05, outstanding: 600.05 }),
      row({ totalPrice: 2000.2, totalPaid: 2000.2, outstanding: 0 }),
      row({ isOverdue: true, totalPrice: 500, totalPaid: 0, outstanding: 500, overdueAmount: 500 }),
      row({ totalPrice: null, outstanding: null, totalPaid: 50 }),
    ]);
    expect(s).toMatchObject({
      bookings: 4,
      billed: 3500.3,
      collected: 2450.25,
      remaining: 1100.05,
      overdue: 500,
      overdueBookings: 1,
      byStatus: { partial: 1, paid: 1, overdue: 1, price_not_set: 1, unpaid: 0 },
    });
    expect(s.collectionPct).toBe(68.6);
    expect(summarize([]).collectionPct).toBeNull();
  });
});
