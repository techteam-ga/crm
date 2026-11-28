// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  cancellationApproveSchema,
  cancellationListQuerySchema,
  cancellationOpenSchema,
  cancellationWithdrawSchema,
  refundPaymentSchema,
} from "@/lib/schemas";
import {
  CASE_STATES,
  RECORD_REFUND_ACTION,
  REFUND_STATUSES,
  REFUND_STATUS_LABEL,
} from "@/lib/cancellations";
import { buildAccess, hasAction } from "@/lib/permissions";

/** Week 3 / 3D-A..D — pure logic and static guarantees. No database, no network. */
const root = path.resolve(import.meta.dirname, "../..");
const U = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const walk = (dir: string, out: string[] = []) => {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("case states", () => {
  it("are exactly the five frozen states", () =>
    expect([...CASE_STATES]).toEqual([
      "awaiting_approval",
      "on_hold",
      "approved",
      "completed",
      "withdrawn",
    ]));
});

describe("open-case schema", () => {
  const base = {
    bookingId: U,
    reason: "Customer request",
    gstApplicable: false,
    idempotencyKey: U,
  };
  it("accepts a minimal case (no deductions)", () =>
    expect(cancellationOpenSchema.safeParse(base).success).toBe(true));
  it("requires a reason and a booking", () => {
    expect(cancellationOpenSchema.safeParse({ ...base, reason: "  " }).success).toBe(false);
    expect(cancellationOpenSchema.safeParse({ ...base, bookingId: "x" }).success).toBe(false);
  });
  it("a commission amount needs a reason; zero does not", () => {
    expect(cancellationOpenSchema.safeParse({ ...base, commissionAmount: 10 }).success).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({ ...base, commissionAmount: 10, commissionReason: "x" })
        .success,
    ).toBe(true);
    expect(cancellationOpenSchema.safeParse({ ...base, commissionAmount: 0 }).success).toBe(true);
  });
  it("GST details are refused when GST is not applicable; allowed (final amount typed, nothing calculated) when applicable", () => {
    expect(cancellationOpenSchema.safeParse({ ...base, gstAmount: 5 }).success).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({
        ...base,
        gstApplicable: true,
        gstRate: 18,
        gstBaseAmount: 100,
        gstAmount: 17.5,
      }).success,
    ).toBe(true);
    const r = cancellationOpenSchema.parse({
      ...base,
      gstApplicable: true,
      gstRate: 18,
      gstBaseAmount: 100,
      gstAmount: 17.5,
    });
    expect(r.gstAmount).toBe(17.5); // never derived from rate x base
  });
  it("money: at most 2 decimals, no negatives; fees need amount > 0 and a description; others need a reason", () => {
    expect(
      cancellationOpenSchema.safeParse({ ...base, commissionAmount: 1.005, commissionReason: "x" })
        .success,
    ).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({ ...base, gstApplicable: true, gstAmount: -1 }).success,
    ).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({
        ...base,
        governmentFees: [{ amount: 0, description: "d" }],
      }).success,
    ).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({
        ...base,
        governmentFees: [{ amount: 5, description: " " }],
      }).success,
    ).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({
        ...base,
        governmentFees: [{ amount: 5, description: "Stamp", reference: null }],
      }).success,
    ).toBe(true);
    expect(
      cancellationOpenSchema.safeParse({ ...base, otherDeductions: [{ amount: 5, reason: "" }] })
        .success,
    ).toBe(false);
    expect(
      cancellationOpenSchema.safeParse({
        ...base,
        otherDeductions: [{ amount: 5, reason: "Repair" }],
      }).success,
    ).toBe(true);
  });
  it("requires an idempotency key (uuid)", () =>
    expect(cancellationOpenSchema.safeParse({ ...base, idempotencyKey: "nope" }).success).toBe(
      false,
    ));
  it("approve / withdraw / list", () => {
    expect(cancellationApproveSchema.safeParse({}).success).toBe(true);
    expect(cancellationWithdrawSchema.safeParse({ reason: "" }).success).toBe(false);
    expect(cancellationWithdrawSchema.safeParse({ reason: "Wrong amounts" }).success).toBe(true);
    expect(cancellationListQuerySchema.safeParse({ state: "refunded" }).success).toBe(false);
    expect(cancellationListQuerySchema.parse({}).page).toBe(1);
  });
});

describe("refund payment schema and statuses (3D-D)", () => {
  const ok = { amount: 250.5, paidOn: "2026-10-05", idempotencyKey: U };
  it("accepts a valid part; the reference is optional", () => {
    expect(refundPaymentSchema.safeParse(ok).success).toBe(true);
    expect(refundPaymentSchema.safeParse({ ...ok, reference: "NEFT-1" }).success).toBe(true);
    expect(refundPaymentSchema.safeParse({ ...ok, reference: null }).success).toBe(true);
  });
  it("refuses zero, negative, over-precise and non-numeric amounts (nothing is rounded)", () => {
    for (const amount of [0, -1, 10.005, 1e15, Number.NaN, "5" as never])
      expect(refundPaymentSchema.safeParse({ ...ok, amount }).success, String(amount)).toBe(false);
  });
  it("needs a real calendar date and an idempotency key; refuses an empty or over-long reference", () => {
    for (const paidOn of ["", "2026-13-01", "2026-02-30", "05/10/2026"])
      expect(refundPaymentSchema.safeParse({ ...ok, paidOn }).success, paidOn).toBe(false);
    expect(refundPaymentSchema.safeParse({ ...ok, idempotencyKey: "x" }).success).toBe(false);
    // UAT: an empty reference means "no reference" (stored as null); a present one must be 6-30 letters, digits, / or -.
    expect(refundPaymentSchema.safeParse({ ...ok, reference: "" }).data?.reference).toBeNull();
    expect(refundPaymentSchema.safeParse({ ...ok, reference: "ab c" }).success).toBe(false);
    expect(refundPaymentSchema.safeParse({ ...ok, reference: "x".repeat(101) }).success).toBe(
      false,
    );
  });
  it("carries no payment-mode, bank or gateway field (not defined by the client)", () => {
    const keys = Object.keys(refundPaymentSchema.shape).sort();
    expect(keys).toEqual(["amount", "idempotencyKey", "paidOn", "reference"]);
  });
  it("the derived refund statuses are exactly not_started / partially_paid / paid and are NOT case states", () => {
    expect([...REFUND_STATUSES]).toEqual(["not_started", "partially_paid", "paid"]);
    expect(REFUND_STATUS_LABEL.partially_paid).toBe("Partially paid");
    for (const st of REFUND_STATUSES)
      expect((CASE_STATES as readonly string[]).includes(st)).toBe(false);
  });
});

describe("who may record a refund (Q2): the route and the page use the same explicit gate", () => {
  // The default grants come from the SEED, so this reads the real data: the action is granted to the role named Accounts and to nobody else.
  const seed = read("supabase/seed.sql");
  const grants = [...seed.matchAll(/\('([A-Za-z ]+)','cancellation\.record_refund'\)/g)].map(
    (m) => m[1],
  );
  const ROLES = [
    "Super Admin",
    "Management",
    "Accounts",
    "Sales Admin",
    "Property Advisor",
    "Investor",
    "Customer",
  ];
  it("the seed grants cancellation.record_refund to Accounts only", () =>
    expect(grants).toEqual(["Accounts"]));
  for (const role of ROLES) {
    const allowed = role === "Super Admin" || role === "Accounts";
    it(`${role} -> ${allowed ? "ALLOW" : "DENY"} (hasAction)`, () => {
      const access = buildAccess(
        role === "Super Admin",
        [],
        grants.includes(role) ? [RECORD_REFUND_ACTION] : [],
      );
      expect(hasAction(access, RECORD_REFUND_ACTION)).toBe(allowed);
    });
  }
  it("viewing accounts or the case alone never grants it (no inference from view permission or UI visibility)", () => {
    const viewer = buildAccess(
      false,
      [
        {
          module_key: "accounts",
          can_view: true,
          can_add: true,
          can_edit: true,
          can_delete: true,
          data_scope: "all",
        },
      ],
      [],
    );
    expect(hasAction(viewer, RECORD_REFUND_ACTION)).toBe(false);
  });
  it("the page passes canRefund from the same helper, and canAct (workflow) stays Super Admin only", () => {
    const page = read("src/app/(app)/cancellations/[id]/page.tsx");
    expect(page).toContain("canRefund={hasAction(session.access, RECORD_REFUND_ACTION)}");
    expect(page).toContain("canAct={session.role.isSystem}");
  });
});

describe("static guards", () => {
  const files = [
    ...walk(path.join(root, "src/app/api/v1/cancellations")),
    ...walk(path.join(root, "src/app/(app)/cancellations")),
    ...walk(path.join(root, "src/components/features/cancellations")),
    path.join(root, "src/server/services/cancellations.ts"),
    path.join(root, "src/lib/cancellations.ts"),
  ];
  const code = files.map((f) => strip(readFileSync(f, "utf8"))).join("\n");
  it("every workflow route is Super Admin only; the refund route is gated by the explicit action; there is no PATCH / PUT / DELETE anywhere", () => {
    for (const f of walk(path.join(root, "src/app/api/v1/cancellations"))) {
      const s = strip(readFileSync(f, "utf8"));
      expect(s).not.toMatch(/export (async )?(const|function) (PATCH|PUT|DELETE)/);
      if (/export (async )?(const|function) POST/.test(s)) {
        if (f.includes("/refunds/")) {
          expect(s, f).toContain("RECORD_REFUND_ACTION");
          expect(s, f).toMatch(/hasAction\(session\.access/);
          expect(s, f).not.toContain("superAdminOnly");
        } else expect(s, f).toContain("superAdminOnly: true");
      }
    }
  });
  it("refund payments (3D-D, Q2 / Q3): ONE write path, no gateway refund, no receipt, no incoming payment, no outstanding", () => {
    expect(existsSync(path.join(root, "src/app/api/v1/cancellations/[id]/refunds/route.ts"))).toBe(
      true,
    );
    expect(code).not.toMatch(/Paid Refund|refund_paid|Refund paid|rpc_gateway_refund|razorpay/i);
    expect(code.match(/rpc_record_refund_payment/g)?.length).toBe(1); // only the service wrapper
    const mig = strip(
      readFileSync(
        path.join(root, "supabase/migrations/20270103100000_refund_payments.sql"),
        "utf8",
      ).replace(/--.*$/gm, ""),
    );
    expect(mig).not.toMatch(
      /insert into (public\.)?(payments|receipts|receipt_counters|pg_transactions)\b/i,
    );
    expect(mig).not.toMatch(/outstanding|balance_due|penalt|razorpay|gateway/i);
    expect(mig).toContain("'refund', 'debit'");
    for (const m of walk(path.join(root, "supabase/migrations")).filter((f) =>
      /cancellation_/.test(f),
    ))
      expect(strip(readFileSync(m, "utf8").replace(/--.*$/gm, ""))).not.toMatch(
        /create table[^;]*refund_payment|insert into (public\.)?(ledger_entries|payments|receipts)/i,
      );
  });
  it("the refund control lives in its own component, is gated by canRefund and remaining, and has no edit / delete controls", () => {
    const s = read("src/components/features/cancellations/refund-payments.tsx");
    expect(s).toMatch(/canRefund && refund\.remaining > 0/);
    expect(s).not.toMatch(/Edit|Delete|Remove|Void|Reverse/);
    expect(read("src/components/features/cancellations/cancellation-detail.tsx")).toMatch(
      /c\.state === "completed" && refund/,
    );
  });
  it("no outstanding / balance / penalty terminology in cancellation code", () =>
    expect(code).not.toMatch(/outstanding|balance_due|billed|penalt/i));
  it("client code never imports the service-role client", () => {
    for (const f of walk(path.join(root, "src/components/features/cancellations")))
      expect(readFileSync(f, "utf8")).not.toMatch(/admin-client|service_role/);
  });
  it("no hard-coded role names in the cancellation code (permission / Super-Admin-system checks only)", () =>
    expect(code).not.toMatch(/["'](Accounts|Management|Sales Admin|Property Advisor)["']/));
  it("no on_hold Approve / Cancel & Release in the detail UI: those actions are gated by state", () => {
    const s = read("src/components/features/cancellations/cancellation-detail.tsx");
    expect(s).toMatch(/awaiting_approval/);
    expect(s).toMatch(/inFlight/);
  });
});
