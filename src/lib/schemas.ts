import { z } from "zod";
import { BOOKING_FILTER_STATUSES, PAYMENT_PLANS } from "./bookings";
import { EMI_COLOURS, MAX_INSTALMENTS } from "./emi";
import { CASE_STATES, REFUND_STATUSES } from "./cancellations";
import { GATEWAY_STATUSES } from "./gateway";
import { isValidMoneyNumber, isValidMoneyText } from "./payments";
import { MANUALLY_SETTABLE, PLOT_STATUSES } from "./plots";
import { PROFESSIONS } from "./associates";
import { COMMISSION_SETTING_KEYS, SETTING_META, limitedError } from "./rank-rules-form";
import {
  BANK_ACCOUNT_RE,
  IFSC_RE,
  MAX_MONEY,
  MESSAGES,
  MIN_AGE_YEARS,
  MIN_YEAR,
  NAME_MAX,
  NAME_MIN,
  PLACE_MAX,
  SPONSOR_CODE_RE,
  hasNameChars,
  isAdult,
  isNotFuture,
  isOnOrAfterMinYear,
  isRealIsoDate,
  isValidAadhaar,
  isValidBankRef,
  isValidEmail,
  isValidGstin,
  isValidPan,
  isValidPincode,
  isValidPlotNo,
  isValidPlotSize,
  isValidProjectText,
  isValidUtr,
  normalizeName,
  normalizeMobile as normalizeMobileImpl,
} from "./validators";

/**
 * Field validators shared by every form (client feedback uses the same functions from ./validators). Optional fields accept "" / null / absent
 * and are stored as null; a value that is present must be well-formed.
 */
const optionalOf = <T extends z.ZodType<string, string>>(f: T) =>
  z
    .union([z.literal(""), f])
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
export const aadhaarField = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .refine(isValidAadhaar, MESSAGES.aadhaar);
export const panField = z.string().trim().toUpperCase().refine(isValidPan, MESSAGES.pan);
export const gstinField = z.string().trim().toUpperCase().refine(isValidGstin, MESSAGES.gstin);
export const emailField = z.string().trim().toLowerCase().refine(isValidEmail, MESSAGES.email);
export const utrField = z.string().trim().toUpperCase().refine(isValidUtr, MESSAGES.utr);
export const bankRefField = z.string().trim().refine(isValidBankRef, MESSAGES.bankRef);
/** Indian mobile number: spaces / dashes / a leading +91 or 0 are tolerated; stored as 10 digits starting 6-9. */
export const normalizeMobile = normalizeMobileImpl;
export const mobileField = z
  .string()
  .trim()
  .transform(normalizeMobileImpl)
  .pipe(z.string().regex(/^[6-9][0-9]{9}$/, MESSAGES.mobile));
export const optMobile = optionalOf(mobileField);
export const optAadhaar = optionalOf(aadhaarField);
export const optPan = optionalOf(panField);
export const optGstin = optionalOf(gstinField);
export const optEmail = optionalOf(emailField);
/** Optional bank / cheque reference ("" / null / absent → null). */
export const optBankRef = optionalOf(bankRefField);

/**
 * Person names and places. PLACEHOLDER name rule – owner-approved 2026-11-23, client to confirm (docs/CLIENT_DECISIONS_REQUIRED.md):
 * letters of any script, space, dot, apostrophe, hyphen; trimmed with internal whitespace collapsed; 2-120 (name) / 2-80 (place) characters;
 * at least one letter; no digits / symbols / emoji. Exactly one message per failure.
 */
const nameLikeField = (max: number, message: string) =>
  z
    .string()
    .transform(normalizeName)
    .superRefine((v, ctx) => {
      const msg = !v
        ? "Required"
        : v.length < NAME_MIN
          ? `At least ${NAME_MIN} characters.`
          : v.length > max
            ? `At most ${max} characters.`
            : !hasNameChars(v)
              ? message
              : null;
      if (msg) ctx.addIssue({ code: "custom", message: msg });
    });
export const nameField = nameLikeField(NAME_MAX, MESSAGES.name);
export const optName = optionalOf(nameField);
export const placeField = nameLikeField(PLACE_MAX, MESSAGES.place);
export const optPlace = optionalOf(placeField);

/** Bank details (associate Complete Profile): IFSC and account number (rules unchanged from the original inline regexes). */
export const ifscField = z.string().trim().toUpperCase().regex(IFSC_RE, MESSAGES.ifsc);
export const bankAccountField = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(BANK_ACCOUNT_RE, MESSAGES.bankAccount));
/** Sponsor Code ("SP-" + 8 hex characters), case-insensitive input, stored upper-case. */
export const sponsorCodeField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SPONSOR_CODE_RE, MESSAGES.sponsorCode);
export const optSponsorCode = optionalOf(sponsorCodeField);

/** YYYY-MM-DD that is a real calendar date. */
export const realDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-10-31.")
  .refine(isRealIsoDate, "Use a real date like 2026-10-31.");
/** A past event (payment, expense, refund / payout paid-on, fee paid-on): a real date, today (India time) or earlier. */
export const pastOrTodayDate = realDateField.refine(
  (v) => isNotFuture(v),
  "The date cannot be in the future.",
);
/**
 * Date of birth: real date, from MIN_YEAR, not in the future, at least MIN_AGE_YEARS old (PLACEHOLDER minimum age – owner-approved 2026-11-23,
 * client to confirm).
 */
export const dobField = realDateField.superRefine((v, ctx) => {
  if (!isRealIsoDate(v)) return;
  const msg = !isOnOrAfterMinYear(v)
    ? `Enter a date of birth from ${MIN_YEAR} onwards.`
    : !isNotFuture(v)
      ? "The date of birth cannot be in the future."
      : !isAdult(v)
        ? `Must be at least ${MIN_AGE_YEARS} years old.`
        : null;
  if (msg) ctx.addIssue({ code: "custom", message: msg });
});
export const optDob = optionalOf(dobField);

/** Money (NUMERIC(14,2)): 0 or more / above 0, at most 2 decimals, never above MAX_MONEY. */
export { MAX_MONEY };
export const professionField = z
  .enum(PROFESSIONS, { error: "Select a profession from the list." })
  .nullable()
  .optional();

/** Shared (client + server) input schemas. The server re-validates everything; these also drive form hints. */
export const userIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{4,32}$/, "4-32 characters: letters, numbers, dot, underscore or hyphen.");

export const loginSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(1).max(128),
    confirmPassword: z.string().min(1).max(128),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const createUserSchema = z.object({
  userId: userIdSchema,
  fullName: nameField,
  roleId: z.uuid(),
  temporaryPassword: z.string().min(1).max(128).optional(),
});

export const updateUserSchema = z
  .object({ fullName: nameField.optional(), roleId: z.uuid().optional() })
  .refine((v) => v.fullName !== undefined || v.roleId !== undefined, {
    message: "Nothing to update.",
  });

export const resetPasswordSchema = z.object({
  temporaryPassword: z.string().min(1).max(128).optional(),
});
export const userStatusSchema = z.object({ status: z.enum(["active", "inactive"]) });

export const panelSchema = z.enum(["admin", "advisor", "customer", "investor"]);
export const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).optional(),
  panel: panelSchema,
});
export const updateRoleSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    description: z.string().trim().max(300).nullable().optional(),
    panel: panelSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });

export const permissionGridSchema = z.object({
  grid: z
    .array(
      z.object({
        module_key: z.string().regex(/^[a-z][a-z0-9_]*$/),
        can_view: z.boolean(),
        can_add: z.boolean(),
        can_edit: z.boolean(),
        can_delete: z.boolean(),
        data_scope: z.enum(["all", "own", "self_downline"]),
      }),
    )
    .max(100),
  actions: z.array(z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/)).max(100),
});

/** Technical guard rails (NOT client business rules) — mirrored by rpc_update_security_settings. */
export const securitySettingsSchema = z.object({
  sessionTimeoutMinutes: z.number().int().min(5).max(480),
  maxFailedLogins: z.number().int().min(3).max(20),
  lockoutMinutes: z.number().int().min(1).max(1440),
  passwordMinLength: z.number().int().min(8).max(64),
  /** Tick only when the client has confirmed the lockout duration; clears the "awaiting confirmation" flag. */
  lockoutConfirmed: z.boolean().default(false),
});

export const auditQuerySchema = z.object({
  action: z.string().trim().max(60).optional(),
  actor: z.string().trim().max(64).optional(),
  outcome: z.enum(["success", "failure"]).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Masters (FR-SET-008). Label uniqueness (per type, case-insensitive) is enforced by the database. */
export const masterTypeKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .max(40);
export const masterItemSchema = z.object({
  label: z.string().trim().min(1, "Required").max(80),
  code: z.string().trim().max(30).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});
export const masterItemUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    code: z.string().trim().max(30).nullable().optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });

/** Projects & plots (FR-PLT-001/004). Only SRS fields; units / bases are undefined by the SRS so none are enforced. */
const money = z
  .number()
  .min(0)
  .max(MAX_MONEY)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "At most 2 decimal places.");
const optText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

const PROJECT_TEXT_MSG = "Use letters, numbers, spaces and & . , ' ( ) / - only.";
const projectText = (max: number) =>
  z
    .string()
    .transform(normalizeName)
    .pipe(
      z
        .string()
        .min(2, "Enter at least 2 characters.")
        .max(max)
        .refine(isValidProjectText, PROJECT_TEXT_MSG),
    );

export const projectSchema = z.object({
  name: projectText(120),
  location: projectText(200).nullable().optional(),
});
export const projectUpdateSchema = projectSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });

export const plotSchema = z.object({
  plotNo: z
    .string()
    .trim()
    .min(1, "Required")
    .max(30)
    .refine(isValidPlotNo, "Use letters, numbers, space, dot, slash or hyphen only."),
  size: optText(40).refine(
    (v) => v == null || isValidPlotSize(v),
    "Use letters, numbers and x * . ' \" / - only.",
  ),
  area: z.number().positive().max(9_999_999_999.99).nullable().optional(),
  rate: money.nullable().optional(),
  facing: optText(30),
  isCorner: z.boolean().optional(),
  premium: money.nullable().optional(),
});
/** `status` accepts ONLY the manual block/unblock values; anything else (reserved, booked, ...) is rejected before the database. */
export const plotUpdateSchema = plotSchema
  .partial()
  .extend({ status: z.enum(MANUALLY_SETTABLE).optional() })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });

export const plotListQuerySchema = z.object({
  q: z.string().trim().max(30).optional(),
  status: z.enum(PLOT_STATUSES).optional(),
  corner: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/**
 * Customers (FR-CRM-001..005). `name` and `sourceId` are required on the Customers screen. Contact / identity fields are optional, but when given
 * they must be valid: 10-digit mobile, email, GSTIN, Aadhaar, PAN. A customer added from the Add Associate booking section
 * (`origin: "associate_booking"`) has no Customer Source (UAT request) and is introduced by that associate.
 */
const optStr = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
const customerBase = z.object({
  name: nameField,
  phone: optMobile,
  email: optEmail,
  address: optStr(500),
  gst: optGstin,
  aadhaar: optAadhaar,
  pan: optPan,
  sourceId: z.uuid("Select a customer source.").nullable().optional(),
});
export const customerSchema = customerBase
  .extend({
    origin: z.literal("associate_booking").optional(),
    associateId: z.uuid().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.origin && !v.sourceId)
      ctx.addIssue({ code: "custom", path: ["sourceId"], message: "Select a customer source." });
  });
export const customerUpdateSchema = customerBase
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });
export const customerListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  source: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  /** Rows per page: 10, 25, 50 or 100 (default 25). */
  limit: z.coerce
    .number()
    .int()
    .refine((n) => [10, 25, 50, 100].includes(n), {
      message: "Rows per page must be 10, 25, 50 or 100.",
    })
    .default(25),
});
export const nomineeSchema = z.object({
  name: nameField,
  relationship: optStr(60),
  phone: optMobile,
});
export const nomineeUpdateSchema = nomineeSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });
export const customerLoginLinkSchema = z.object({ userId: z.uuid().nullable() });

/** Bookings (FR-BKG-001..004, 006). Rate / discount units are undefined by the SRS: only "zero or more, 2 decimals" is enforced. */
export const bookingReserveSchema = z.object({
  plotId: z.uuid("Select a plot."),
  customerId: z.uuid("Select a customer."),
  associateId: z.uuid("Select an associate.").nullable().optional(),
});
export const bookingConfirmSchema = z.object({
  rate: money,
  discount: money,
  paymentPlan: z.enum(PAYMENT_PLANS, { error: "Choose EMI or Full Payment." }),
});
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-10-31.");
export const bookingListQuerySchema = z.object({
  project: z.uuid().optional(),
  status: z.enum(BOOKING_FILTER_STATUSES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** "reservations" = the Reservations screen (P12): only unreleased reservations, active and expired. */
  view: z.enum(["reservations"]).optional(),
  /** selling associate (staff filter) */
  associate: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/**
 * Manual payments (Week 3 / 3A). Amount: greater than zero, at most 2 decimals, never rounded. Overpayment is NOT checked
 * (CD-10) and no price is known (CD-2). `idempotencyKey` is a per-submission request key (duplicate protection).
 */
export const paymentCreateSchema = z.object({
  bookingId: z.uuid("Select a booking."),
  customerId: z.uuid(),
  amount: z
    .number("Enter the amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  paymentTypeId: z.uuid("Select a payment type."),
  paymentModeId: z.uuid("Select a payment mode."),
  /** UTR / transaction reference: optional, but when given it must be a valid UTR (12-22 letters / digits). */
  txnRef: optionalOf(utrField),
  /** the date the money was received: a real date, today (India time) or earlier */
  paymentDate: pastOrTodayDate,
  idempotencyKey: z.uuid(),
  /** Optional explicit EMI allocation (3C): apply this payment to ONE instalment of the booking. Never inferred. */
  instalmentId: z.uuid().nullable().optional(),
});
export const paymentListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  project: z.uuid().optional(),
  /** payment_mode / payment_type master item ids */
  mode: z.uuid().optional(),
  type: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Receipts (Week 3 / 3B). Search by receipt number or customer name; dates are the PAYMENT date on the receipt. */
export const receiptListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  project: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/**
 * EMI (Week 3 / 3C). A schedule is supplied EXPLICITLY, instalment by instalment (no generator, no price check: CD-2 / CD-6).
 * Amounts: above 0, at most 2 decimals, never rounded. Sequence numbers must be 1..n in order; due dates must increase.
 */
export const emiScheduleSchema = z.object({
  bookingId: z.uuid("Select a booking."),
  customerId: z.uuid(),
  instalments: z
    .array(
      z.object({
        seq: z.number().int().min(1).max(MAX_INSTALMENTS),
        dueDate: realDateField,
        amount: z
          .number("Enter the amount.")
          .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
      }),
    )
    .min(1, "Add at least one instalment.")
    .max(MAX_INSTALMENTS)
    // same rule as the form: numbered 1..n in order, each due date after the previous one
    .superRefine((rows, ctx) => {
      rows.forEach((r, i) => {
        if (r.seq !== i + 1)
          ctx.addIssue({
            code: "custom",
            path: [i, "seq"],
            message: "Instalments must be numbered 1, 2, 3… in order.",
          });
        if (i > 0 && r.dueDate <= rows[i - 1]!.dueDate)
          ctx.addIssue({
            code: "custom",
            path: [i, "dueDate"],
            message: "Must be after the previous due date.",
          });
      });
    }),
});
export const emiRedDecisionSchema = z.object({
  remark: z.string().trim().min(1, "A remark is required.").max(500),
});
/** A REAL calendar date (rejects 2026-13-01 / 2026-02-30), used by the new EMI due-date filter. */
const calendarDate = isoDate.refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, "Use a real date like 2026-10-31.");
export const emiListQuerySchema = z.object({
  colour: z.enum([...EMI_COLOURS, "review"]).optional(),
  project: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  /**
   * EMI operational filter (NOT the final FR-ACC-008 Outstanding report): keeps bookings that have at least one instalment that is not fully
   * paid and whose due date lies in [dueFrom, dueTo] (either bound optional).
   */
  dueFrom: calendarDate.optional(),
  dueTo: calendarDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const redApprovalListQuerySchema = z.object({
  decision: z.enum(["pending", "approved", "rejected"]).optional(),
  q: z.string().trim().max(60).optional(),
  project: z.uuid().optional(),
  /** requested-for date range */
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/**
 * Online payments (Week 3 / 3E). An order records what the CRM intends to collect; the amount follows the same rule as a manual payment
 * (above 0, at most 2 decimals, never rounded). NO gateway fee is added (OI-14). The instalment, if any, is named explicitly (never inferred).
 */
export const gatewayOrderCreateSchema = z.object({
  bookingId: z.uuid("Select a booking."),
  customerId: z.uuid(),
  amount: z
    .number("Enter the amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  paymentTypeId: z.uuid("Select a payment type."),
  paymentModeId: z.uuid("Select a payment mode."),
  instalmentId: z.uuid().nullable().optional(),
  idempotencyKey: z.uuid(),
});
const gatewayId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid reference.");
/** The browser's checkout response. INFORMATIONAL: it can move an order toward pending, never create money. */
export const gatewayCallbackSchema = z
  .object({
    orderId: gatewayId,
    paymentId: gatewayId,
    signature: z.string().regex(/^[0-9a-fA-F]{16,128}$/, "Invalid signature."),
  })
  .strict();
export const gatewayListQuerySchema = z.object({
  status: z.enum(GATEWAY_STATUSES).optional(),
  q: z.string().trim().max(60).optional(),
  project: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
/** Local FAKE gateway driver (development only): what the payer does at the fake checkout. */
export const gatewayFakeDriveSchema = z.object({
  orderId: gatewayId,
  scenario: z.enum(["pay", "authorize", "fail"]),
  /** Also deliver the gateway's signed webhook to the real webhook handler, in-process. */
  deliverWebhook: z.boolean().default(false),
});

/**
 * Project expenses (Week 3 / 3F-A1). Only what the SRS defines: project, expense head, amount (above 0, at most 2 decimals, never rounded).
 * `idempotencyKey` is a per-submission request key (duplicate protection). There is no date / description / status input.
 */
export const expenseCreateSchema = z.object({
  projectId: z.uuid("Select a project."),
  expenseHeadId: z.uuid("Select an expense head."),
  amount: z
    .number("Enter the amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  idempotencyKey: z.uuid(),
  /** optional: defaults to today (India time) in the database; never in the future */
  expenseDate: pastOrTodayDate.optional(),
  description: z.string().trim().max(500, "At most 500 characters.").optional(),
});
export const expenseEditSchema = z.object({
  expenseHeadId: z.uuid("Select an expense head."),
  amount: z
    .number("Enter the amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  expenseDate: pastOrTodayDate,
  description: z.string().trim().max(500, "At most 500 characters.").optional(),
});
/** A written reason (3 to 500 characters) for a consequential, irreversible action: void an expense, reverse a payment. */
export const reasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Give a reason of at least 3 characters.")
    .max(500, "At most 500 characters."),
});
export const expenseListQuerySchema = z.object({
  project: z.uuid().optional(),
  head: z.uuid().optional(),
  /** recorded-on date range (there is no separate expense date field yet) */
  from: isoDate.optional(),
  to: isoDate.optional(),
  status: z.enum(["active", "voided"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/**
 * Cancellation (Week 3 / 3D-B). Super Admin only (enforced again by the database). Money: at most 2 decimals, never rounded; zero allowed only for
 * the commission and GST amounts. GST: the FINAL deduction is typed (provisional, Q5): no rate is assumed, nothing is calculated.
 */
const moneyZeroOk = z
  .number("Enter an amount.")
  .refine(
    (n) => Number.isFinite(n) && n >= 0 && n <= MAX_MONEY && isValidMoneyText(String(n)),
    "Enter 0 or an amount with at most 2 decimal places.",
  );
const cancelText = (max: number, msg: string) => z.string().trim().min(1, msg).max(max);
export const cancellationFeeSchema = z.object({
  amount: z
    .number("Enter the fee amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  description: cancelText(300, "Describe the government fee."),
  reference: optionalOf(bankRefField),
});
export const cancellationOtherSchema = z.object({
  amount: z
    .number("Enter the deduction amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  reason: cancelText(300, "Give the reason for the deduction."),
});
export const cancellationOpenSchema = z
  .object({
    bookingId: z.uuid("Select a booking."),
    reason: cancelText(1000, "Give the reason for the cancellation."),
    commissionAmount: moneyZeroOk.default(0),
    commissionReason: z.string().trim().max(500).nullable().optional(),
    gstApplicable: z.boolean(),
    gstRate: z
      .number()
      .refine(
        (n) => Number.isFinite(n) && n >= 0 && n <= 100 && /^\d{1,3}(\.\d{1,4})?$/.test(String(n)),
        "A rate between 0 and 100 with at most 4 decimals.",
      )
      .nullable()
      .optional(),
    gstBaseAmount: moneyZeroOk.nullable().optional(),
    gstAmount: moneyZeroOk.default(0),
    governmentFees: z.array(cancellationFeeSchema).max(50).default([]),
    otherDeductions: z.array(cancellationOtherSchema).max(50).default([]),
    redApprovalId: z.uuid().nullable().optional(),
    idempotencyKey: z.uuid(),
  })
  .superRefine((v, ctx) => {
    if (v.commissionAmount > 0 && !v.commissionReason?.trim())
      ctx.addIssue({
        code: "custom",
        path: ["commissionReason"],
        message: "Give the reason for the commission deduction.",
      });
    if (!v.gstApplicable && (v.gstAmount !== 0 || v.gstRate != null || v.gstBaseAmount != null))
      ctx.addIssue({
        code: "custom",
        path: ["gstAmount"],
        message: "GST details were entered but GST is marked as not applicable.",
      });
  });
export const cancellationApproveSchema = z.object({
  remark: z.string().trim().max(500).nullable().optional(),
});
export const cancellationWithdrawSchema = z.object({
  reason: cancelText(500, "Give the reason for withdrawing the case."),
});
export const cancellationListQuerySchema = z.object({
  state: z.enum(CASE_STATES).optional(),
  project: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  /** opened-on date range */
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Refunds (P19, BRD CAN-002): COMPLETED cancellation cases and their derived refund status. Dates are the Cancel & Release date. */
export const refundListQuerySchema = z.object({
  status: z.enum(REFUND_STATUSES).optional(),
  project: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Global customer ledger (P21): pick a customer, then date range + page. */
export const ledgerPageQuerySchema = z.object({
  customer: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

/** Outstanding & Overdue (FR-ACC-008): filter by project, customer name and next due date; state defaults to "still owes money". */
export const outstandingListQuerySchema = z.object({
  project: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  state: z.enum(["outstanding", "overdue", "all"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Settings > Late Penalty (P39): enabled flag, rule, value (rupees or percent) and grace days. All PLACEHOLDERS (CD-9). */
export const penaltySettingsSchema = z
  .object({
    enabled: z.boolean(),
    ruleType: z.enum(["flat", "percent_of_instalment"]),
    value: z
      .number("Enter a value.")
      .min(0, "Enter 0 or more.")
      .max(999_999_999_999.99, "That value is too large.")
      .refine(
        (n) => Number.isFinite(n) && Math.round(n * 100) / 100 === n,
        "At most 2 decimal places.",
      ),
    graceDays: z
      .number("Enter the grace days.")
      .int("Whole days only.")
      .min(0, "0 or more.")
      .max(365, "At most 365."),
  })
  .refine((v) => v.ruleType !== "percent_of_instalment" || v.value <= 100, {
    path: ["value"],
    message: "A percentage cannot exceed 100.",
  })
  .refine((v) => !v.enabled || v.value > 0, {
    path: ["value"],
    message: "Set a value above 0 before enabling the penalty.",
  });

/** Notifications list: optional unread-only filter + paging. */
export const notificationListQuerySchema = z.object({
  unread: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  archived: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Export format for every list / ledger download. */
export const exportFormatSchema = z.object({ format: z.enum(["xlsx", "pdf"]) });

/** Settings > Payment Gateway (PGW-006): the ON / OFF flag and the test / live mode ONLY. No credential field exists or is accepted. */
export const gatewaySettingsSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(["test", "live"]),
});

/** Refund payment (3D-D): one manual part of a completed case's approved refund. No payment mode / bank fields (not defined by the client, Q10). */
export const refundPaymentSchema = z.object({
  amount: z
    .number("Enter the amount.")
    .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
  paidOn: pastOrTodayDate,
  reference: optionalOf(bankRefField),
  idempotencyKey: z.uuid(),
});

/**
 * Associates (Week 4 / 4A; FR-ASC-001, FR-ACC-006, P22). Add takes name, rank, joining date and optional GST; the Associate Code is generated by
 * the server (never accepted from the client). Edit may change ONLY name, joining date and GST: rank, code, status and login link have their own
 * controlled paths (`.strict()` refuses any other key, so they cannot be smuggled into an edit).
 */
const associateName = nameField;
const associateGst = optGstin;
const associateMobile = optMobile;
const associateEmail = optEmail;
export const associateCreateSchema = z
  .object({
    fullName: associateName,
    rankId: z.uuid("Select a rank."),
    joiningDate: pastOrTodayDate,
    gst: associateGst,
    sponsorId: z.uuid("Select a sponsor.").nullable().optional(),
    mobile: associateMobile,
    email: associateEmail,
    profession: professionField,
    aadhaar: optAadhaar,
    pan: optPan,
    idempotencyKey: z.uuid(),
  })
  .strict();
export const associateUpdateSchema = z
  .object({
    fullName: associateName,
    joiningDate: pastOrTodayDate,
    gst: associateGst,
    mobile: associateMobile,
    email: associateEmail,
    profession: professionField,
    aadhaar: optAadhaar,
    pan: optPan,
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update." });
export const associateListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  rank: z.uuid().optional(),
  status: z.enum(["active", "inactive"]).optional(),
  approval: z.enum(["pending", "approved", "rejected"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  /** Directory layout (presentation only). */
  view: z.enum(["cards", "table"]).optional(),
});
/** Public Join Form (FR-ASC-005). Strict: no rank, status, code or sponsor id can be supplied; the sponsor is found by its code only. */
export const associateJoinSchema = z
  .object({
    sponsorCode: sponsorCodeField,
    fullName: associateName,
    mobile: mobileField,
    email: associateEmail,
    // Self-registration with a login (owner decision 2026-11-21, OI-12): the applicant chooses the User ID and password. The password
    // policy (minimum length from Settings) is checked on the server before the account is created.
    dateOfBirth: optDob,
    city: optPlace,
    state: optPlace,
    loginId: userIdSchema,
    password: z.string().min(1, "Choose a password.").max(128),
    confirmPassword: z.string().max(128),
  })
  .strict()
  .refine((v) => v.password === v.confirmPassword, {
    message: "The passwords do not match.",
    path: ["confirmPassword"],
  });
/** Complete Profile (after approval): KYC, bank, nominee, joining fee. The database re-checks every rule and the required documents. */
export const onboardingCompleteSchema = z
  .object({
    dateOfBirth: optDob,
    addressLine: z.string().trim().min(1, "Required").max(300, "At most 300 characters."),
    city: placeField,
    state: placeField,
    pincode: z.string().trim().refine(isValidPincode, MESSAGES.pincode),
    pan: panField,
    aadhaar: aadhaarField,
    profession: professionField,
    bankAccountHolder: nameField,
    bankAccountNumber: bankAccountField,
    bankIfsc: ifscField,
    bankName: z.string().trim().max(120, "At most 120 characters.").optional().nullable(),
    nomineeName: nameField,
    nomineeRelationship: z.string().trim().max(60, "At most 60 characters.").optional().nullable(),
    nomineePhone: optMobile,
    feeMode: z.string().trim().max(40).optional().nullable(),
    /** joining-fee reference: optional, but when given it must be a bank / cheque reference (6-30 letters, digits, / or -) */
    feeReference: optBankRef,
    feePaidOn: optionalOf(pastOrTodayDate),
  })
  .strict();
export const sponsorCodeParamSchema = sponsorCodeField;
export const associateDecisionSchema = z
  .object({
    approve: z.boolean(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((v) => v.approve || !!v.reason, { message: "Enter the reason.", path: ["reason"] });
export const associateLoginLinkSchema = z.object({ userId: z.uuid().nullable() }).strict();

/** Settings > Users list: server search (User ID, name or role) + page (Stream E). */
export const usersQuerySchema = z.object({
  q: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/* ---- Week 4 / 4D–4H: sales tracking, commission, payouts, career, investors, rank rules -------------------------------------------------------- */
export const salesQuerySchema = z
  .object({
    view: z.enum(["individual", "team", "rank", "project"]).default("individual"),
    from: calendarDate.optional(),
    to: calendarDate.optional(),
    project: z.uuid().optional(),
    associate: z.uuid().optional(),
    rank: z.uuid().optional(),
    format: z.enum(["csv"]).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: "The From date must be on or before the To date.",
    path: ["to"],
  });
/** Associate search (name or Associate Code) shared by the commission / payout lists. */
const associateSearch = z.string().trim().max(60).optional();
export const commissionQuerySchema = z.object({
  q: associateSearch,
  associate: z.uuid().optional(),
  type: z.enum(["direct", "leadership", "incentive", "sponsor"]).optional(),
  status: z.enum(["generated", "in_payout", "paid"]).optional(),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const payoutQuerySchema = z.object({
  q: associateSearch,
  status: z.enum(["generated", "verified", "approved", "payable", "paid", "rejected"]).optional(),
  associate: z.uuid().optional(),
  /** generated-on range (India dates) */
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const payoutGenerateSchema = z
  .object({ associateId: z.uuid().nullable().optional() })
  .strict();
export const payoutRejectSchema = z
  .object({ reason: z.string().trim().min(1, "Enter the reason.").max(500) })
  .strict();
export const payoutPaidSchema = z
  .object({
    paidOn: pastOrTodayDate,
    reference: z.string().trim().min(1, "Enter the payment reference.").pipe(bankRefField),
  })
  .strict();
export const promotionDecisionSchema = z
  .object({ approve: z.boolean(), note: z.string().trim().max(500).optional() })
  .strict()
  .refine((v) => v.approve || !!v.note, { message: "Enter the reason.", path: ["note"] });
/** numeric(5,2): at most 2 decimals (same check as the Commission Rules editor, src/lib/rank-rules-form.ts). */
const twoDp = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const pctField = z.number().min(0).max(100).refine(twoDp, "At most 2 decimal places.").nullable();
const countField = z.number().int().min(0).max(100_000).nullable();
export const rankRulesSchema = z
  .object({
    directPct: pctField,
    leadershipPct: pctField,
    reviewMonths: z.number().int().min(1).max(120).nullable(),
    salesTarget: z.number().int().min(1).max(1_000_000).nullable(),
    achievePercent: z
      .number()
      .min(1)
      .max(100)
      .refine(twoDp, "At most 2 decimal places.")
      .nullable(),
    teamRequired: countField,
    activeRequired: countField,
    eligibleRequired: countField,
  })
  .strict();
/** One commission / career setting; the value's shape depends on the key (same limits as the database function and the editor). */
export const commissionSettingSchema = z
  .object({
    key: z.enum(COMMISSION_SETTING_KEYS),
    value: z.number("Enter a number."),
  })
  .strict()
  .superRefine((v, ctx) => {
    const msg = limitedError(String(v.value), SETTING_META[v.key].limit, { required: true });
    if (msg) ctx.addIssue({ code: "custom", path: ["value"], message: msg });
  });
export const investmentCreateSchema = z
  .object({
    fullName: associateName,
    mobile: associateMobile,
    email: associateEmail,
    amount: z
      .number("Enter the amount.")
      .refine(isValidMoneyNumber, "Enter an amount above 0 with at most 2 decimal places."),
    projectId: z.uuid().nullable().optional(),
    sponsorCode: optSponsorCode,
    note: z.string().trim().max(500).nullable().optional(),
    idempotencyKey: z.uuid(),
  })
  .strict();
export const investmentVerifySchema = z
  .object({
    reference: z.string().trim().min(1, "Enter the payment reference.").pipe(bankRefField),
  })
  .strict();
/** Investor List: search (investor name, code or mobile), payment status, page. */
export const investorQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  status: z.enum(["pending", "received_verified"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export const investorLoginLinkSchema = z.object({ userId: z.uuid().nullable() }).strict();

/** Reports (Phase 5 / G14): one query shape for every report; each report reads only the filters it declares (src/lib/reports.ts). */
export const reportQuerySchema = z.object({
  project: z.uuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  q: z.string().trim().max(60).optional(),
  status: z.string().trim().max(20).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** Online Payments reconcile (PGW-005): a note only; no amount, status or money can be supplied. */
export const reconcileSchema = z.object({
  note: z.string().trim().min(3, "Enter a note of at least 3 characters.").max(500),
});

/** Payments › Payment Collect: customer / plot search, project and collection status. */
export const paymentCollectQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  project: z.uuid().optional(),
  status: z.enum(["overdue", "unpaid", "partial", "paid", "price_not_set"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
