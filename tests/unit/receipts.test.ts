// @vitest-environment node
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  amountInWordsInr,
  customerRef,
  formatInrText,
  isPlaceholderScheme,
  receiptFilename,
  type ReceiptSnapshot,
} from "@/lib/receipts";
import { receiptListQuerySchema } from "@/lib/schemas";
import { buildReceiptPdf } from "@/server/receipts/pdf";
import {
  issueReceipt,
  receiptPdfAccess,
  receiptStorageKey,
  toReceiptDto,
  type ReceiptDeps,
} from "@/server/services/receipts";

const U = (n: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const snapshot: ReceiptSnapshot = {
  schema_version: 1,
  payment_id: U(1),
  project: "Eco Vista",
  plot_no: "A-3",
  customer: "Asha Verma",
  associate: null,
  payment_type: "ZZ-TEST Type",
  payment_mode: "ZZ-TEST Mode",
  amount: "1234567.50",
  txn_ref: "UTR-9",
  payment_date: "2026-10-05",
  collected_by: "Accounts User",
};
const input = {
  receiptNo: "DEV-RCPT-000042",
  numberingScheme: "dev-placeholder-v1",
  issuedAt: "2026-10-05T09:00:00Z",
  snapshot,
};
/** pdf-lib writes standard-font text as hex strings inside Flate-compressed content streams: inflate them and search. */
const hex = (t: string) => Buffer.from(t, "latin1").toString("hex").toUpperCase();
const streams = new Map<Uint8Array, string>();
const content = (bytes: Uint8Array) => {
  const hit = streams.get(bytes);
  if (hit !== undefined) return hit;
  const raw = Buffer.from(bytes);
  let out = "";
  let from = 0;
  for (;;) {
    const start = raw.indexOf("stream", from, "latin1");
    if (start < 0) break;
    const end = raw.indexOf("endstream", start, "latin1");
    if (end < 0) break;
    let s0 = start + 6;
    if (raw[s0] === 0x0d) s0++;
    if (raw[s0] === 0x0a) s0++;
    try {
      out += inflateSync(raw.subarray(s0, end)).toString("latin1");
    } catch {
      /* not a Flate stream */
    }
    from = end + 9;
  }
  streams.set(bytes, out);
  return out;
};
const has = (bytes: Uint8Array, t: string) =>
  content(bytes)
    .toUpperCase()
    .includes(`<${hex(t)}>`);

describe("receipt helpers", () => {
  it("formats exact decimal text with Indian grouping — no floats", () => {
    expect(formatInrText("1234567.5")).toBe("12,34,567.50");
    expect(formatInrText("100000.50")).toBe("1,00,000.50");
    expect(formatInrText("999999999999.99")).toBe("9,99,99,99,99,999.99");
    expect(formatInrText("0.1")).toBe("0.10");
    expect(formatInrText("12")).toBe("12.00");
    expect(formatInrText("abc")).toBe("abc");
  });
  it("writes amounts in words in the Indian system (exact text, no floats)", () => {
    expect(amountInWordsInr("101000.00")).toBe("Rupees One Lakh One Thousand Only");
    expect(amountInWordsInr("1234567.50")).toBe(
      "Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven and Fifty Paise Only",
    );
    expect(amountInWordsInr("0.50")).toBe("Fifty Paise Only");
    expect(amountInWordsInr("0")).toBe("Rupees Zero Only");
    expect(amountInWordsInr("125000000")).toBe("Rupees Twelve Crore Fifty Lakh Only");
    expect(amountInWordsInr("10487")).toBe("Rupees Ten Thousand Four Hundred Eighty-Seven Only");
    expect(amountInWordsInr("abc")).toBe("");
  });
  it("derives a readable customer reference from the id (placeholder: no customer code column)", () => {
    expect(customerRef("a1b2c3d4-0000-4000-8000-000000000000")).toBe("CUST-A1B2C3D4");
    expect(customerRef(null)).toBeNull();
    expect(customerRef(undefined)).toBeNull();
  });
  it("recognises the DEV placeholder scheme only", () => {
    expect(isPlaceholderScheme("dev-placeholder-v1")).toBe(true);
    expect(isPlaceholderScheme("client-confirmed-v1")).toBe(false);
  });
  it("makes safe download names even when a future number format contains separators", () => {
    expect(receiptFilename("DEV-RCPT-000001")).toBe("Receipt-DEV-RCPT-000001.pdf");
    expect(receiptFilename("FY26/27/0001")).toBe("Receipt-FY26-27-0001.pdf");
    expect(receiptFilename("../../x")).toBe("Receipt-..-..-x.pdf"); // no path separators survive
    expect(receiptFilename("///")).toBe("Receipt-receipt.pdf");
  });
  it("derives the storage key only from the receipt's own ids", () => {
    expect(receiptStorageKey(U(2), U(3))).toBe(`receipts/${U(2)}/${U(3)}.pdf`);
  });
  it("list query validates filters", () => {
    expect(receiptListQuerySchema.parse({})).toEqual({ page: 1 });
    expect(receiptListQuerySchema.safeParse({ from: "05-10-2026" }).success).toBe(false);
    expect(receiptListQuerySchema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
  });
});

describe("receipt PDF (SwapnaBhoomi layouts, rendered from the snapshot only)", () => {
  const v2Base = {
    ...snapshot,
    schema_version: 2,
    customer_id: U(4),
    associate: "Sunita Sharma",
    customer_phone: "+91 98765 43210",
    payment_mode: "UPI",
    payment_mode_code: "UPI",
    total_price: "4785000.00",
  } satisfies ReceiptSnapshot;
  const booking: ReceiptSnapshot = {
    ...v2Base,
    receipt_kind: "booking",
    payment_type: "Booking Token",
    payment_type_code: "TOKEN",
    paid_before: "0.00",
    paid_to_date: "1234567.50",
    outstanding: "3550432.50",
  };
  const emi: ReceiptSnapshot = {
    ...v2Base,
    receipt_kind: "money",
    payment_type: "EMI Instalment",
    payment_type_code: "EMI",
    amount: "10487.00",
    paid_before: "101000.00",
    paid_to_date: "111487.00",
    outstanding: "367013.00",
    emi_seq: 1,
    emi_count: 36,
  };
  const pdfOf = (snap: ReceiptSnapshot, over: Partial<typeof input> = {}) =>
    buildReceiptPdf({ ...input, ...over, snapshot: snap });

  it("first payment: a single-page BOOKING AMOUNT RECEIPT with the client's fields", async () => {
    const bytes = await pdfOf(booking);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeGreaterThan(doc.getPage(0).getHeight()); // landscape
    expect(doc.getTitle()).toBe("Booking Amount Receipt DEV-RCPT-000042");
    for (const t of [
      "BOOKING AMOUNT ",
      "RECEIPT",
      "DEV-RCPT-000042",
      "Received with Thanks from",
      "Asha Verma",
      "Contact No.",
      "+91 98765 43210",
      "12,34,567.50",
      "Amount in Words",
      "Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven and Fifty Paise Only",
      "Payment Mode",
      "Cheque / Transaction No. :",
      "UTR-9",
      "On Account of",
      "Booking Amount",
      "Eco Vista",
      "A-3",
      "Collected by Accounts User | Associate Sunita Sharma",
      "SwapnaBhoomi Township.",
      "Authorized Signature",
      "05",
      "10",
      "2026",
    ])
      expect(has(bytes, t), t).toBe(true);
  });
  it("later payment: a MONEY RECEIPT with the payment details table and EMI number", async () => {
    const bytes = await pdfOf(emi);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Money Receipt DEV-RCPT-000042");
    for (const t of [
      "MONEY RECEIPT",
      "EMI / PART / BALANCE PAYMENT",
      "05/10/2026",
      "Asha Verma",
      `CUST-${U(4).slice(0, 8).toUpperCase()}`,
      "Payment Details",
      "Total Plot Value",
      "47,85,000.00",
      "Previous Payment Received",
      "1,01,000.00",
      "Current EMI Received",
      "10,487.00",
      "Total Payment Received",
      "1,11,487.00",
      "Outstanding Balance",
      "3,67,013.00",
      "UPI",
      "01 / 36",
      "UTR-9",
      "Approved",
      "Authorized Signature",
    ])
      expect(has(bytes, t), t).toBe(true);
    expect(has(bytes, "BOOKING AMOUNT ")).toBe(false);
  });
  it("a v1 snapshot (issued before layout v2) renders as a MONEY RECEIPT with '-' for figures it never recorded", async () => {
    const bytes = await pdfOf(snapshot);
    expect((await PDFDocument.load(bytes)).getTitle()).toBe("Money Receipt DEV-RCPT-000042");
    expect(has(bytes, "12,34,567.50")).toBe(true);
    expect(has(bytes, "Current Payment Received")).toBe(true);
    expect(has(bytes, "-")).toBe(true);
    expect(has(bytes, "47,85,000.00")).toBe(false);
  });
  it("prints NO tax / invoice / legal wording", async () => {
    for (const snap of [booking, emi]) {
      const text = Buffer.from(await pdfOf(snap)).toString("latin1");
      for (const bad of ["GSTIN", "GST", "SAC", "HSN", "TAX INVOICE", "Tax Invoice", "Declaration"])
        expect(text.toUpperCase().includes(`<${hex(bad)}>`), bad).toBe(false);
    }
  });
  it("never invents a value: absent phone / reference / price stay empty or '-'", async () => {
    const bytes = await pdfOf({ ...emi, txn_ref: null, total_price: null, outstanding: null });
    expect(has(bytes, "UTR-9")).toBe(false);
    expect(has(bytes, "47,85,000.00")).toBe(false);
    const b = await pdfOf({ ...booking, customer_phone: null, txn_ref: null });
    expect(has(b, "+91 98765 43210")).toBe(false);
    expect(has(b, "UTR-9")).toBe(false);
  });
  it("ticks 'Other' with the label for a payment mode outside the printed options", async () => {
    const bytes = await pdfOf({
      ...booking,
      payment_mode: "Demand Draft",
      payment_mode_code: "DD",
    });
    expect(has(bytes, "Demand Draft")).toBe(true);
  });
  it("flags the DEV placeholder numbering on both layouts, and drops the flag for a confirmed scheme", async () => {
    const flag = "DEV PLACEHOLDER receipt numbering - not a final receipt number format.";
    for (const snap of [booking, emi]) {
      expect(has(await pdfOf(snap), flag)).toBe(true);
      expect(has(await pdfOf(snap, { numberingScheme: "client-confirmed-v1" }), flag)).toBe(false);
    }
  });
  it("is deterministic: the same snapshot always yields identical bytes (safe to regenerate)", async () => {
    for (const snap of [booking, emi]) {
      const a = await pdfOf(snap);
      const b = await pdfOf(snap);
      expect(createHash("sha256").update(a).digest("hex")).toBe(
        createHash("sha256").update(b).digest("hex"),
      );
    }
  });
  it("uses only the snapshot: changing it changes the PDF, nothing else can", async () => {
    const a = await pdfOf(emi);
    const b = await pdfOf({ ...emi, amount: "1.00" });
    expect(has(b, "1.00")).toBe(true);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).not.toBe(0);
  });
  it("survives characters the fonts cannot print (shown as '?', never a crash)", async () => {
    for (const snap of [booking, emi]) {
      const bytes = await pdfOf({ ...snap, customer: "आशा Verma" });
      expect(has(bytes, "??? Verma") || has(bytes, "???? Verma")).toBe(true);
    }
  });
});

const row = (over: Record<string, unknown> = {}) => ({
  id: U(3),
  payment_id: U(1),
  booking_id: U(4),
  customer_id: U(2),
  amount: 1234567.5,
  receipt_no: "DEV-RCPT-000042",
  numbering_scheme: "dev-placeholder-v1",
  origin: "payment",
  issued_at: "2026-10-05T09:00:00Z",
  snapshot,
  receipt_documents: null,
  ...over,
});
function deps(
  opts: {
    receipt?: unknown;
    hasDoc?: boolean;
    signed?: (string | null)[];
    uploadFails?: boolean;
    registerFails?: boolean;
    auditFails?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const signed = [...(opts.signed ?? ["https://signed.example/a"])];
  const self: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === "maybeSingle")
          return () =>
            Promise.resolve({
              data:
                opts.receipt === undefined
                  ? row(opts.hasDoc ? { receipt_documents: { id: U(9) } } : {})
                  : opts.receipt,
              error: null,
            });
        return () => self;
      },
    },
  );
  const d: ReceiptDeps = {
    db: { from: () => self } as never,
    storage: {
      upload: vi.fn(async (path: string, bytes: Uint8Array) => {
        calls.push(`upload:${path}:${bytes.byteLength > 1000}`);
        if (opts.uploadFails) throw new Error("boom");
      }),
      signedUrl: vi.fn(async () => {
        calls.push("sign");
        return signed.shift() ?? null;
      }),
    },
    registerDocument: vi.fn(async (id: string) => {
      calls.push(`register:${id}`);
      if (opts.registerFails) throw new Error("boom");
    }),
    auditAccess: vi.fn(async () => {
      calls.push("audit");
      if (opts.auditFails) throw new Error("audit down");
    }),
  };
  return { d, calls };
}
const meta = { ip: "10.0.0.1", userAgent: "t" } as never;

describe("receipt PDF access (SEC-05)", () => {
  it("first access: renders from the snapshot, stores under the derived key, registers it, audits BEFORE signing, returns a 60 s link", async () => {
    const { d, calls } = deps();
    const r = await receiptPdfAccess(d, U(3), U(8), meta);
    expect(r).toEqual({
      url: "https://signed.example/a",
      expiresInSeconds: 60,
      filename: "Receipt-DEV-RCPT-000042.pdf",
    });
    expect(calls).toEqual([
      `upload:receipts/${U(2)}/${U(3)}.pdf:true`,
      `register:${U(3)}`,
      "audit",
      "sign",
    ]);
    expect(d.storage.signedUrl).toHaveBeenCalledWith(`receipts/${U(2)}/${U(3)}.pdf`, 60);
  });
  it("later access: no regeneration, just audit then sign", async () => {
    const { d, calls } = deps({ hasDoc: true });
    await receiptPdfAccess(d, U(3), U(8), meta);
    expect(calls).toEqual(["audit", "sign"]);
  });
  it("self-heals when the stored object has gone missing (rebuilds from the snapshot, then signs)", async () => {
    const { d, calls } = deps({ hasDoc: true, signed: [null, "https://signed.example/b"] });
    const r = await receiptPdfAccess(d, U(3), U(8), meta);
    expect(r.url).toBe("https://signed.example/b");
    expect(calls.map((c) => c.split(":")[0])).toEqual([
      "audit",
      "sign",
      "upload",
      "register",
      "sign",
    ]);
  });
  it("answers 404 when the receipt is not visible to the caller (RLS) — nothing is generated, audited or signed", async () => {
    const { d, calls } = deps({ receipt: null });
    await expect(receiptPdfAccess(d, U(3), U(8), meta)).rejects.toMatchObject({ status: 404 });
    expect(calls).toEqual([]);
  });
  it("fails closed with 502 if the PDF cannot be stored, and never issues a link", async () => {
    const { d, calls } = deps({ uploadFails: true });
    await expect(receiptPdfAccess(d, U(3), U(8), meta)).rejects.toMatchObject({
      status: 502,
      code: "PDF_GENERATION_FAILED",
    });
    expect(calls).not.toContain("sign");
    const r = deps({ registerFails: true });
    await expect(receiptPdfAccess(r.d, U(3), U(8), meta)).rejects.toMatchObject({ status: 502 });
    expect(r.calls).not.toContain("sign");
  });
  it("fails closed if the access cannot be audited: no link is issued", async () => {
    const { d, calls } = deps({ hasDoc: true, auditFails: true });
    await expect(receiptPdfAccess(d, U(3), U(8), meta)).rejects.toThrow("audit down");
    expect(calls).not.toContain("sign");
  });
  it("answers 404 FILE_UNAVAILABLE if even regeneration cannot produce a link", async () => {
    const { d } = deps({ hasDoc: true, signed: [null, null] });
    await expect(receiptPdfAccess(d, U(3), U(8), meta)).rejects.toMatchObject({
      status: 404,
      code: "FILE_UNAVAILABLE",
    });
  });
  it("the returned link is the only URL-like value: the result carries no storage key or bucket", async () => {
    const { d } = deps({ hasDoc: true });
    const r = await receiptPdfAccess(d, U(3), U(8), meta);
    expect(JSON.stringify(r)).not.toMatch(/receipts\/|bucket|service|secret/i);
  });
});

describe("receipt service mapping and issuance", () => {
  it("maps rows to the view model", () => {
    const v = toReceiptDto(row() as never);
    expect(v).toMatchObject({
      receiptNo: "DEV-RCPT-000042",
      origin: "payment",
      hasDocument: false,
      amount: 1234567.5,
    });
    expect(
      toReceiptDto(row({ origin: "backfill", receipt_documents: [{ id: U(9) }] }) as never),
    ).toMatchObject({ origin: "backfill", hasDocument: true });
  });
  it("issueReceipt only calls the database function and reports replays", async () => {
    const rpc = vi.fn(async () => ({
      data: { id: U(3), receipt_no: "DEV-RCPT-000042", replayed: true },
      error: null,
    }));
    expect(await issueReceipt({ rpc } as never, U(1))).toEqual({
      id: U(3),
      receiptNo: "DEV-RCPT-000042",
      replayed: true,
    });
    expect(rpc).toHaveBeenCalledWith("rpc_issue_receipt", { p_payment_id: U(1) });
  });
});
