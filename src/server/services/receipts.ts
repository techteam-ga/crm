import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  receiptFilename,
  RECEIPT_PDF_TTL_SECONDS,
  type ReceiptSnapshot,
  type ReceiptView,
} from "@/lib/receipts";
import type { ClientMeta } from "@/server/auth/request-meta";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { AppError } from "@/server/http/errors";
import { buildReceiptPdf } from "@/server/receipts/pdf";
import {
  createSupabaseReceiptStorage,
  type ReceiptStorage,
} from "@/server/storage/receipt-storage";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const RECEIPT_PAGE_SIZE = 25;
const COLS =
  "id, payment_id, booking_id, customer_id, amount, receipt_no, numbering_scheme, origin, issued_at, snapshot, receipt_documents(id), reversal:payment_reversals(id)";

type Row = {
  id: string;
  payment_id: string;
  booking_id: string;
  customer_id: string;
  amount: number;
  receipt_no: string;
  numbering_scheme: string;
  origin: string;
  issued_at: string;
  snapshot: unknown;
  receipt_documents?: { id: string } | { id: string }[] | null;
  reversal?: { id: string } | { id: string }[] | null;
};

export const toReceiptDto = (r: Row): ReceiptView => ({
  id: r.id,
  paymentId: r.payment_id,
  bookingId: r.booking_id,
  customerId: r.customer_id,
  amount: r.amount,
  receiptNo: r.receipt_no,
  numberingScheme: r.numbering_scheme,
  origin: r.origin === "backfill" ? "backfill" : "payment",
  issuedAt: r.issued_at,
  snapshot: r.snapshot as ReceiptSnapshot,
  hasDocument: Array.isArray(r.receipt_documents)
    ? r.receipt_documents.length > 0
    : !!r.receipt_documents,
  reversed: Array.isArray(r.reversal) ? r.reversal.length > 0 : !!r.reversal,
});

/** Only characters that are harmless inside a PostgREST filter value / LIKE pattern. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim();

export async function listReceipts(
  db: Db,
  f: { q?: string; project?: string; from?: string; to?: string; page: number; pageSize?: number },
) {
  const size = f.pageSize ?? RECEIPT_PAGE_SIZE;
  let q = db.from("receipts").select(COLS, { count: "exact" });
  // The receipt snapshot (immutable) carries the project NAME; resolve the chosen project's name through the caller's own RLS.
  if (f.project) {
    const { data: pr, error: pe } = await db
      .from("projects")
      .select("name")
      .eq("id", f.project)
      .maybeSingle();
    if (pe) throw pe;
    q = q.eq("snapshot->>project", pr?.name ?? "__no_such_project__");
  }
  const term = f.q ? safe(f.q) : "";
  if (term) q = q.or(`receipt_no.ilike.*${term}*,snapshot->>customer.ilike.*${term}*`);
  if (f.from) q = q.gte("snapshot->>payment_date", f.from);
  if (f.to) q = q.lte("snapshot->>payment_date", f.to);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q
    .order("issued_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  return {
    receipts: ((data ?? []) as unknown as Row[]).map(toReceiptDto),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

export async function getReceipt(db: Db, id: string): Promise<ReceiptView> {
  const { data, error } = await db.from("receipts").select(COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Receipt not found.");
  return toReceiptDto(data as unknown as Row);
}

/** Issue the canonical receipt for a payment recorded BEFORE receipts existed (idempotent; returns the existing one if present). */
export async function issueReceipt(db: Db, paymentId: string) {
  const { data, error } = await db.rpc("rpc_issue_receipt", { p_payment_id: paymentId });
  if (error) throw error;
  const r = data as { id: string; receipt_no: string; replayed: boolean };
  return { id: r.id, receiptNo: r.receipt_no, replayed: r.replayed };
}

export type ReceiptDeps = {
  /** User-scoped client: RLS (accounts.view + scope) is the authority for reading the receipt. */
  db: Db;
  storage: ReceiptStorage;
  /** Records the PDF in receipt_documents (service role, server only; the key is derived from the receipt inside the database). */
  registerDocument: (
    receiptId: string,
    path: string,
    size: number,
    sha256: string,
  ) => Promise<void>;
  /** Records that a signed link was issued (never the link itself). Must succeed BEFORE a link is issued. */
  auditAccess: (actor: string, receiptId: string, meta: ClientMeta) => Promise<void>;
};

/** Storage key derived from the receipt itself (never from user input). */
export const receiptStorageKey = (customerId: string, receiptId: string) =>
  `receipts/${customerId}/${receiptId}.pdf`;

/**
 * Short-lived authorised access to ONE receipt PDF (SEC-05). Order: read the receipt under the caller's RLS (IDOR guard) ->
 * render the PDF from the SNAPSHOT if it is not stored yet -> audit the access (fail closed) -> sign a 60-second URL.
 * The PDF bytes are a pure function of the immutable snapshot, so generating twice or re-uploading is harmless. If a stored
 * object has gone missing the file is regenerated from the snapshot (self-heal).
 */
export async function receiptPdfAccess(
  deps: ReceiptDeps,
  receiptId: string,
  actor: string,
  meta: ClientMeta,
) {
  const receipt = await getReceipt(deps.db, receiptId);
  const path = receiptStorageKey(receipt.customerId, receipt.id);

  const generate = async () => {
    const bytes = await buildReceiptPdf({
      receiptNo: receipt.receiptNo,
      numberingScheme: receipt.numberingScheme,
      issuedAt: receipt.issuedAt,
      snapshot: receipt.snapshot,
    });
    await deps.storage.upload(path, bytes);
    await deps.registerDocument(
      receipt.id,
      path,
      bytes.byteLength,
      createHash("sha256").update(bytes).digest("hex"),
    );
  };

  if (!receipt.hasDocument) {
    try {
      await generate();
    } catch (e) {
      console.error("RECEIPT_PDF_GENERATION_FAILED:", e instanceof Error ? e.message : "unknown");
      throw new AppError(
        502,
        "PDF_GENERATION_FAILED",
        "The receipt PDF could not be prepared. Please try again.",
      );
    }
  }
  await deps.auditAccess(actor, receipt.id, meta);
  let url = await deps.storage.signedUrl(path, RECEIPT_PDF_TTL_SECONDS);
  if (!url) {
    try {
      await generate(); // the stored object is missing: rebuild it from the snapshot
    } catch {
      throw new AppError(
        502,
        "PDF_GENERATION_FAILED",
        "The receipt PDF could not be prepared. Please try again.",
      );
    }
    url = await deps.storage.signedUrl(path, RECEIPT_PDF_TTL_SECONDS);
  }
  if (!url)
    throw new AppError(
      404,
      "FILE_UNAVAILABLE",
      "The file is not available. Please contact an administrator.",
    );
  return {
    url,
    expiresInSeconds: RECEIPT_PDF_TTL_SECONDS,
    filename: receiptFilename(receipt.receiptNo),
  };
}

/**
 * Best-effort eager PDF for a freshly posted (gateway) payment: render from the immutable snapshot and store it. The PDF is a pure
 * function of the snapshot, so running this twice, or never (the first download generates it), is harmless. Never throws into a webhook.
 */
export async function ensureReceiptPdf(
  deps: Pick<ReceiptDeps, "db" | "storage" | "registerDocument">,
  receiptId: string,
): Promise<void> {
  const receipt = await getReceipt(deps.db, receiptId);
  if (receipt.hasDocument) return;
  const bytes = await buildReceiptPdf({
    receiptNo: receipt.receiptNo,
    numberingScheme: receipt.numberingScheme,
    issuedAt: receipt.issuedAt,
    snapshot: receipt.snapshot,
  });
  const path = receiptStorageKey(receipt.customerId, receipt.id);
  await deps.storage.upload(path, bytes);
  await deps.registerDocument(
    receipt.id,
    path,
    bytes.byteLength,
    createHash("sha256").update(bytes).digest("hex"),
  );
}

/** Production wiring for the eager PDF after a gateway posting (service role, server only; routes must not import the admin client). */
export async function ensureReceiptPdfAsService(receiptId: string): Promise<void> {
  await ensureReceiptPdf(
    {
      db: createSupabaseAdminClient(),
      storage: createSupabaseReceiptStorage(),
      registerDocument: registerReceiptDocument,
    },
    receiptId,
  );
}

/** Production adapters (service role, server only). */
export async function registerReceiptDocument(
  receiptId: string,
  path: string,
  size: number,
  sha256: string,
) {
  const { error } = await createSupabaseAdminClient().rpc("rpc_register_receipt_document", {
    p_receipt_id: receiptId,
    p_path: path,
    p_size: size,
    p_sha256: sha256,
  });
  if (error) throw new Error(`register document failed: ${error.message}`);
}

export async function auditReceiptAccess(actor: string, receiptId: string, meta: ClientMeta) {
  const { error } = await createSupabaseAdminClient().rpc("rpc_audit_receipt_access", {
    p_actor: actor,
    p_receipt_id: receiptId,
    p_ip: (meta.ip ?? null) as unknown as string,
    p_ua: (meta.userAgent ?? null) as unknown as string,
  });
  if (error) throw new Error(`audit write failed: ${error.message}`);
}
