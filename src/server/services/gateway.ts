import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  toPaise,
  type CheckoutInfo,
  type GatewayConfigView,
  type GatewayStatus,
  type GatewayTransactionView,
  type ReviewReason,
} from "@/lib/gateway";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { normaliseWebhook } from "@/server/gateway/events";
import type { GatewayAdapter, GatewayPayment } from "@/server/gateway/port";
import { sha256Hex } from "@/server/gateway/signature";
import { getGatewayAdapter } from "@/server/gateway";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const GATEWAY_PAGE_SIZE = 25;
const MAX_WEBHOOK_BYTES = 256 * 1024;

/**
 * The service-only database functions, behind a small port so the same code runs against the real database (service role) and against the
 * local PGlite test database. These are the ONLY paths that can change a gateway transaction or post a gateway payment.
 */
export type GatewayRpcName =
  | "rpc_attach_gateway_order"
  | "rpc_gateway_note_checkout"
  | "rpc_apply_gateway_event"
  | "rpc_audit_pg_recheck";
export type GatewayRpc = (fn: GatewayRpcName, args: Record<string, unknown>) => Promise<unknown>;

export const adminGatewayRpc: GatewayRpc = async (fn, args) => {
  const { data, error } = await createSupabaseAdminClient().rpc(fn as never, args as never);
  if (error) throw error;
  return data;
};

type ApplyResult = {
  outcome?: string;
  status?: string;
  duplicate?: boolean;
  replayed?: boolean;
  payment_id?: string | null;
  receipt_id?: string | null;
  receipt_no?: string | null;
  reason?: string | null;
};
export type GatewayOutcome = {
  outcome: string;
  status: string | null;
  replayed: boolean;
  duplicate: boolean;
  paymentId: string | null;
  receiptId: string | null;
  reason: string | null;
};
const toOutcome = (r: ApplyResult): GatewayOutcome => ({
  outcome: r.outcome ?? (r.duplicate ? "duplicate" : "unknown"),
  status: r.status ?? null,
  replayed: !!r.replayed,
  duplicate: !!r.duplicate,
  paymentId: r.payment_id ?? null,
  receiptId: r.receipt_id ?? null,
  reason: r.reason ?? null,
});

// ---- order creation (a signed-in user; the database decides eligibility) -------------------------------------------------------------
export type CreateOrderInput = {
  bookingId: string;
  customerId: string;
  amount: number;
  paymentTypeId: string;
  paymentModeId: string;
  instalmentId?: string | null;
  idempotencyKey: string;
};

/**
 * 1. the database function records the intended order (permission, scope, booking, instalment remaining, enabled flag, idempotency);
 * 2. the gateway creates its order; 3. the gateway order id is attached once. A repeated request returns the same order. No gateway fee is
 * added: the order amount IS the amount the CRM wants to collect.
 */
export async function createGatewayOrder(
  deps: { db: Db; adapter: GatewayAdapter; rpc: GatewayRpc },
  v: CreateOrderInput,
): Promise<CheckoutInfo> {
  const create = async () => {
    const { data, error } = await deps.db.rpc("rpc_create_gateway_order", {
      p_booking_id: v.bookingId,
      p_customer_id: v.customerId,
      p_amount: v.amount,
      p_payment_type_id: v.paymentTypeId,
      p_payment_mode_id: v.paymentModeId,
      p_idempotency_key: v.idempotencyKey,
      p_instalment_id: (v.instalmentId ?? null) as string,
    });
    if (error) throw error;
    return data as {
      id: string;
      replayed: boolean;
      status: GatewayStatus;
      gateway_order_id: string | null;
      amount_paise: number;
    };
  };
  let r = await create();
  if (!r.gateway_order_id) {
    if (r.status !== "created")
      throw new AppError(409, "CONFLICT", "This online payment can no longer be started.");
    const o = await deps.adapter.createOrder({
      receipt: r.id,
      amountPaise: r.amount_paise,
      currency: "INR",
    });
    try {
      await deps.rpc("rpc_attach_gateway_order", { p_id: r.id, p_order_id: o.orderId });
      r = { ...r, gateway_order_id: o.orderId };
    } catch (e) {
      // a concurrent duplicate request attached its own order first: use that one (the database keeps exactly one)
      r = await create();
      if (!r.gateway_order_id) throw e;
    }
  }
  return {
    transactionId: r.id,
    orderId: r.gateway_order_id as string,
    amountPaise: Number(r.amount_paise),
    currency: "INR",
    keyId: deps.adapter.keyId,
    fake: deps.adapter.isFake,
    replayed: r.replayed,
    status: r.status,
  };
}

// ---- applying a gateway-reported payment (server-to-server fetch or re-check) ----------------------------------------------------------
const OUTCOME_OF: Record<GatewayPayment["status"], "captured" | "authorized" | "failed" | null> = {
  captured: "captured",
  authorized: "authorized",
  failed: "failed",
  created: null,
};

export async function applyGatewayPayment(
  rpc: GatewayRpc,
  p: GatewayPayment,
): Promise<GatewayOutcome | null> {
  const outcome = OUTCOME_OF[p.status];
  if (!outcome) return null;
  const r = (await rpc("rpc_apply_gateway_event", {
    p_event_id: null as unknown as string,
    p_event_type: null as unknown as string,
    p_order_id: p.orderId,
    p_payment_id: p.paymentId,
    p_outcome: outcome,
    p_amount_paise: p.amountPaise,
    p_currency: p.currency,
    p_payload_sha256: null as unknown as string,
    p_verified_via: "server_fetch",
    p_paid_at: p.capturedAt as string,
    p_failure_code: p.errorCode as string,
  })) as ApplyResult;
  return toOutcome(r);
}

// ---- the browser callback: INFORMATIONAL ONLY ----------------------------------------------------------------------------------------
/**
 * The browser says "I paid" and hands back {order, payment, signature}. A valid checkout signature proves an ATTEMPT: the transaction moves
 * toward `pending` and nothing else. Money is posted only if the SERVER itself then confirms the capture with the gateway (server-to-server
 * fetch); if that is not possible or not captured yet, the verified webhook will settle it. An invalid signature changes nothing.
 */
export async function handleCheckoutCallback(
  deps: { adapter: GatewayAdapter; rpc: GatewayRpc },
  v: { orderId: string; paymentId: string; signature: string },
): Promise<GatewayOutcome & { confirmed: boolean }> {
  if (!deps.adapter.verifyCheckoutSignature(v)) {
    throw new AppError(422, "INVALID_SIGNATURE", "The payment response could not be verified.");
  }
  const note = (await deps.rpc("rpc_gateway_note_checkout", { p_order_id: v.orderId })) as {
    found: boolean;
    status?: string;
  };
  if (!note.found) throw new AppError(404, "NOT_FOUND", "Online payment not found.");
  let confirmed: GatewayOutcome | null = null;
  try {
    const p = await deps.adapter.fetchPayment(v.paymentId);
    if (p && p.orderId === v.orderId) confirmed = await applyGatewayPayment(deps.rpc, p);
  } catch (e) {
    console.error("PG_CONFIRM_FETCH_FAILED:", e instanceof Error ? e.message : "unknown"); // the webhook will still settle it
  }
  if (confirmed) return { ...confirmed, confirmed: true };
  return {
    ...toOutcome({ outcome: "pending", status: note.status ?? "pending" }),
    confirmed: false,
  };
}

// ---- the webhook: the source of truth ------------------------------------------------------------------------------------------------
export type WebhookResponse = {
  status: number;
  body: {
    data?: GatewayOutcome | { outcome: "ignored" };
    error?: { code: string; message: string };
  };
};
const reject = (status: number, code: string, message: string): WebhookResponse => ({
  status,
  body: { error: { code, message } },
});

/**
 * Order of operations (nothing touches the database before the signature is proven):
 * size cap -> signature over the RAW body (constant-time) -> event id -> parse -> database function (dedupes, locks, verifies, posts).
 * An invalid signature writes NO database row and NO audit row, only a safe server log line (no body, no signature, no secret).
 */
export async function processWebhook(
  deps: {
    adapter: GatewayAdapter;
    rpc: GatewayRpc;
    afterPosted?: (o: GatewayOutcome) => Promise<void>;
    /** The configured body cap (the request layer already enforced it while streaming; this is the defensive second check). */
    maxBytes?: number;
  },
  rawBody: string,
  headers: { signature: string | null; eventId: string | null },
): Promise<WebhookResponse> {
  if (Buffer.byteLength(rawBody, "utf8") > (deps.maxBytes ?? MAX_WEBHOOK_BYTES))
    return reject(413, "TOO_LARGE", "Request too large.");
  if (!deps.adapter.verifyWebhookSignature(rawBody, headers.signature)) {
    console.warn("PG_WEBHOOK_REJECTED: invalid signature");
    return reject(400, "INVALID_SIGNATURE", "Invalid signature.");
  }
  if (!headers.eventId || !/^[A-Za-z0-9_.:-]{1,100}$/.test(headers.eventId))
    return reject(400, "BAD_REQUEST", "Invalid event.");
  const ev = normaliseWebhook(rawBody);
  if (!ev) return reject(400, "BAD_REQUEST", "Invalid event.");
  if (!ev.orderId) return { status: 200, body: { data: { outcome: "ignored" } } }; // signed, but nothing of ours to act on
  if (ev.outcome === "captured" && (!ev.paymentId || ev.amountPaise === null))
    return reject(400, "BAD_REQUEST", "Invalid event.");

  const r = toOutcome(
    (await deps.rpc("rpc_apply_gateway_event", {
      p_event_id: headers.eventId,
      p_event_type: ev.eventType,
      p_order_id: ev.orderId,
      p_payment_id: ev.paymentId as string,
      p_outcome: ev.outcome,
      p_amount_paise: ev.amountPaise as number,
      p_currency: ev.currency as string,
      p_payload_sha256: sha256Hex(rawBody),
      p_verified_via: "webhook",
      p_paid_at: ev.paidAt as string,
      p_failure_code: ev.failureCode as string,
    })) as ApplyResult,
  );
  if (r.outcome === "posted" && !r.replayed && r.receiptId && deps.afterPosted) {
    try {
      await deps.afterPosted(r);
    } catch (e) {
      console.error("PG_RECEIPT_PDF_FAILED:", e instanceof Error ? e.message : "unknown"); // never fails the webhook; the PDF is rebuilt on first download
    }
  }
  return { status: 200, body: { data: r } };
}

// ---- reconciliation (P18 "Re-check Status") --------------------------------------------------------------------------------------------
export async function recheckTransaction(
  deps: {
    db: Db;
    adapter: GatewayAdapter;
    rpc: GatewayRpc;
    /** Reader for the transaction (defaults to the RLS-scoped read; replaceable so the logic runs against the local test database). */
    read?: (id: string) => Promise<Pick<GatewayTransactionView, "status" | "gatewayOrderId">>;
  },
  id: string,
  actor: string,
): Promise<{ status: GatewayStatus; changed: boolean }> {
  const read = deps.read ?? ((i: string) => getGatewayTransaction(deps.db, i));
  const before = await read(id);
  if (!before.gatewayOrderId)
    throw new AppError(409, "CONFLICT", "This transaction has no gateway order yet.");
  let last: GatewayOutcome | null = null;
  const list = await deps.adapter.fetchOrderPayments(before.gatewayOrderId);
  // captured first so a captured payment wins over an earlier failed attempt on the same order
  const rank = { captured: 0, authorized: 1, failed: 2, created: 3 } as const;
  for (const p of [...list].sort((a, b) => rank[a.status] - rank[b.status])) {
    const r = await applyGatewayPayment(deps.rpc, p);
    if (r) last = r;
  }
  const after = await read(id);
  await deps.rpc("rpc_audit_pg_recheck", {
    p_actor: actor,
    p_pg_transaction_id: id,
    p_result: last?.outcome ?? "no_change",
  });
  return { status: after.status, changed: after.status !== before.status };
}

// ---- reading (RLS: online_payments.view, scope all) ----------------------------------------------------------------------------------------
const COLS =
  "id, booking_id, customer_id, instalment_id, amount, currency, mode, status, review_reason, failure_code, gateway_order_id, gateway_payment_id, verified_via, created_at, updated_at";

type Row = {
  id: string;
  booking_id: string;
  customer_id: string;
  instalment_id: string | null;
  amount: number;
  currency: string;
  mode: string;
  status: string;
  review_reason: string | null;
  failure_code: string | null;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  verified_via: string | null;
  created_at: string;
  updated_at: string;
};
const one = <T>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

type PayLink = {
  id: string;
  pg_transaction_id: string | null;
  receipt?: { id: string; receipt_no: string } | { id: string; receipt_no: string }[] | null;
};
type Link = { paymentId: string; receiptId: string | null; receiptNo: string | null };
type Ctx = {
  link?: Link;
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  instalmentSeq: number | null;
};

/** Plain, separate lookups (no composite-foreign-key embeds): payment/receipt links, booking context, instalment numbers. */
async function contexts(db: Db, rows: Row[]): Promise<Map<string, Ctx>> {
  const out = new Map<string, Ctx>();
  if (!rows.length) return out;
  const ids = rows.map((r) => r.id);
  const links = new Map<string, Link>();
  const pays = await db
    .from("payments")
    .select("id, pg_transaction_id, receipt:receipts(id, receipt_no)")
    .in("pg_transaction_id", ids);
  if (pays.error) throw pays.error;
  for (const p of (pays.data ?? []) as unknown as PayLink[]) {
    const rc = one(p.receipt);
    if (p.pg_transaction_id)
      links.set(p.pg_transaction_id, {
        paymentId: p.id,
        receiptId: rc?.id ?? null,
        receiptNo: rc?.receipt_no ?? null,
      });
  }
  const bookings = new Map<
    string,
    { customerName: string | null; projectName: string | null; plotNo: string | null }
  >();
  const bids = [...new Set(rows.map((r) => r.booking_id))];
  const bk = await db
    .from("bookings")
    .select("id, customers(name), plots(plot_no, projects(name))")
    .in("id", bids);
  if (bk.error) throw bk.error;
  type B = {
    id: string;
    customers: { name: string } | null;
    plots: { plot_no: string; projects: { name: string } | null } | null;
  };
  for (const b of (bk.data ?? []) as unknown as B[])
    bookings.set(b.id, {
      customerName: b.customers?.name ?? null,
      projectName: b.plots?.projects?.name ?? null,
      plotNo: b.plots?.plot_no ?? null,
    });
  const seqs = new Map<string, number>();
  const iids = [...new Set(rows.map((r) => r.instalment_id).filter((x): x is string => !!x))];
  if (iids.length) {
    const ins = await db.from("emi_instalments").select("id, seq").in("id", iids);
    if (ins.error) throw ins.error;
    for (const i of ins.data ?? []) seqs.set(i.id, i.seq);
  }
  for (const r of rows) {
    const b = bookings.get(r.booking_id);
    out.set(r.id, {
      link: links.get(r.id),
      customerName: b?.customerName ?? null,
      projectName: b?.projectName ?? null,
      plotNo: b?.plotNo ?? null,
      instalmentSeq: r.instalment_id ? (seqs.get(r.instalment_id) ?? null) : null,
    });
  }
  return out;
}

const toView = (r: Row, c: Ctx | undefined): GatewayTransactionView => ({
  id: r.id,
  bookingId: r.booking_id,
  customerId: r.customer_id,
  customerName: c?.customerName ?? null,
  projectName: c?.projectName ?? null,
  plotNo: c?.plotNo ?? null,
  instalmentSeq: c?.instalmentSeq ?? null,
  amount: r.amount,
  currency: "INR",
  mode: r.mode === "live" ? "live" : "test",
  status: r.status as GatewayStatus,
  reviewReason: (r.review_reason as ReviewReason | null) ?? null,
  failureCode: r.failure_code,
  gatewayOrderId: r.gateway_order_id,
  gatewayPaymentId: r.gateway_payment_id,
  verifiedVia:
    r.verified_via === "webhook" || r.verified_via === "server_fetch" ? r.verified_via : null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  paymentId: c?.link?.paymentId ?? null,
  receiptId: c?.link?.receiptId ?? null,
  receiptNo: c?.link?.receiptNo ?? null,
});

export type GatewayListFilters = {
  status?: string;
  q?: string;
  project?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize?: number;
};

/** Filters (status, customer name, project, created date) and paging run in SQL over the security_invoker view pg_transaction_list. */
export async function listGatewayTransactions(db: Db, f: GatewayListFilters) {
  const size = f.pageSize ?? GATEWAY_PAGE_SIZE;
  let q = db.from("pg_transaction_list").select(COLS, { count: "exact" });
  if (f.status) q = q.eq("status", f.status);
  if (f.project) q = q.eq("project_id", f.project);
  const term = (f.q ?? "").replace(/[^A-Za-z0-9._ -]/g, "").trim();
  if (term) q = q.ilike("customer_name", `%${term}%`);
  if (f.from) q = q.gte("created_at", f.from);
  if (f.to) q = q.lte("created_at", `${f.to}T23:59:59.999Z`);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  const ctx = await contexts(db, rows);
  return {
    transactions: rows.map((r) => toView(r, ctx.get(r.id))),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

export async function getGatewayTransaction(db: Db, id: string): Promise<GatewayTransactionView> {
  const { data, error } = await db.from("pg_transactions").select(COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Online payment not found.");
  const row = data as unknown as Row;
  const ctx = await contexts(db, [row]);
  return toView(row, ctx.get(id));
}

/** Gateway configuration state for display (NEVER a key value): enabled flag, mode, and whether the server has an adapter. */
export async function gatewayConfig(db: Db): Promise<GatewayConfigView> {
  // Read through the narrow database function (the `settings` table itself is readable only by settings-permission holders, so Accounts / Management
  // / Sales Admin would otherwise always see "Disabled").
  const { data, error } = await db.rpc("rpc_gateway_settings");
  if (error) throw error;
  const s = data as unknown as { enabled: boolean; mode: string };
  const adapter = getGatewayAdapter();
  return {
    enabled: s.enabled === true,
    mode: typeof s.mode === "string" ? s.mode : "test",
    configured: !!adapter,
    adapter: adapter ? "fake" : "none",
  };
}

export type ReconciliationView = { note: string; reconciledAt: string; reconciledByName: string | null; statusAtTime: string };

/** The reconciliation note for a transaction (FR-PGW-005), read through the caller's RLS-scoped client; null when it has not been reconciled. */
export async function getReconciliation(db: Db, transactionId: string): Promise<ReconciliationView | null> {
  const { data, error } = await db
    .from("pg_reconciliations")
    .select("note, reconciled_at, status_at_time, users:users!pg_reconciliations_reconciled_by_fkey(full_name)")
    .eq("pg_transaction_id", transactionId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const u = (data as unknown as { users: { full_name: string } | { full_name: string }[] | null }).users;
  return {
    note: data.note,
    reconciledAt: data.reconciled_at,
    statusAtTime: data.status_at_time,
    reconciledByName: (Array.isArray(u) ? u[0] : u)?.full_name ?? null,
  };
}

/** Mark a transaction reconciled with a note. The database function is the permission (payment.reconcile), validation and audit boundary. */
export async function reconcileTransaction(db: Db, transactionId: string, note: string) {
  const { data, error } = await db.rpc("rpc_reconcile_pg_transaction", {
    p_transaction_id: transactionId,
    p_note: note,
  });
  if (error) throw error;
  return data as unknown as { id: string; reconciled_at: string; status: string };
}

export { toPaise };
