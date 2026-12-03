import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  BookingOption,
  BookingPaymentSummary,
  LedgerRow,
  LedgerTotals,
  PaymentOption,
  PaymentView,
} from "@/lib/payments";
import { AppError } from "@/server/http/errors";
import { fetchAll, withTruncation, type Truncatable } from "./fetch-all";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const PAYMENT_PAGE_SIZE = 25;

const COLS =
  "id, booking_id, customer_id, amount, txn_ref, payment_date, source, created_at, payment_type:master_items!payments_payment_type_id_fkey(label), payment_mode:master_items!payments_payment_mode_id_fkey(label), receipt:receipts(id, receipt_no), reversal:payment_reversals(reversed_at, reason), allocation:emi_allocations(emi_instalments(seq)), bookings!inner(customers!inner(name), plots!inner(plot_no, project_id, projects(name)))";

type Alloc = { emi_instalments: { seq: number } | { seq: number }[] | null };
type Row = {
  id: string;
  booking_id: string;
  customer_id: string;
  amount: number;
  txn_ref: string | null;
  payment_date: string;
  source: string;
  created_at: string;
  payment_type: { label: string } | null;
  payment_mode: { label: string } | null;
  /** Kept optional for legacy/test-shaped rows; live queries read the booking relation. */
  customers?: { name: string } | null;
  receipt?: { id: string; receipt_no: string } | { id: string; receipt_no: string }[] | null;
  reversal?: { reversed_at: string; reason: string } | { reversed_at: string; reason: string }[] | null;
  allocation?: Alloc | Alloc[] | null;
  bookings: {
    customers?: { name: string } | null;
    plots: { plot_no: string; project_id: string; projects: { name: string } | null } | null;
  } | null;
};

export const toPaymentDto = (r: Row): PaymentView => {
  const rc = Array.isArray(r.receipt) ? (r.receipt[0] ?? null) : (r.receipt ?? null);
  const rv = Array.isArray(r.reversal) ? (r.reversal[0] ?? null) : (r.reversal ?? null);
  const al = Array.isArray(r.allocation) ? (r.allocation[0] ?? null) : (r.allocation ?? null);
  const ins = al
    ? Array.isArray(al.emi_instalments)
      ? (al.emi_instalments[0] ?? null)
      : al.emi_instalments
    : null;
  return {
    id: r.id,
    bookingId: r.booking_id,
    customerId: r.customer_id,
    customerName: r.bookings?.customers?.name ?? r.customers?.name ?? null,
    projectName: r.bookings?.plots?.projects?.name ?? null,
    plotNo: r.bookings?.plots?.plot_no ?? null,
    amount: r.amount,
    paymentTypeLabel: r.payment_type?.label ?? null,
    paymentModeLabel: r.payment_mode?.label ?? null,
    txnRef: r.txn_ref,
    paymentDate: r.payment_date,
    source: r.source === "gateway" ? "gateway" : "manual",
    createdAt: r.created_at,
    receiptId: rc?.id ?? null,
    receiptNo: rc?.receipt_no ?? null,
    instalmentSeq: ins?.seq ?? null,
    reversedAt: rv?.reversed_at ?? null,
    reversalReason: rv?.reason ?? null,
  };
};

/** Only characters that are harmless inside a PostgREST filter value / LIKE pattern. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim();

export type PaymentFilters = {
  q?: string;
  project?: string;
  /** payment_mode / payment_type master item ids */
  mode?: string;
  type?: string;
  from?: string;
  to?: string;
};

/** The same filters for the list, the count and the filtered total, so the three can never disagree. */
function paymentFilter<T>(q: T, f: PaymentFilters): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any = q;
  if (f.q && safe(f.q)) r = r.ilike("bookings.customers.name", `%${safe(f.q)}%`);
  if (f.project) r = r.eq("bookings.plots.project_id", f.project);
  if (f.mode) r = r.eq("payment_mode_id", f.mode);
  if (f.type) r = r.eq("payment_type_id", f.type);
  if (f.from) r = r.gte("payment_date", f.from);
  if (f.to) r = r.lte("payment_date", f.to);
  return r as T;
}

export async function listPayments(
  db: Db,
  f: PaymentFilters & { page: number; pageSize?: number },
) {
  const size = f.pageSize ?? PAYMENT_PAGE_SIZE;
  const q = paymentFilter(db.from("payments").select(COLS, { count: "exact" }), f);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  return {
    payments: ((data ?? []) as unknown as Row[]).map(toPaymentDto),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

/** Sum of the amounts of ALL payments matching the filters (not just the page): the SECURITY INVOKER SQL aggregate payments_filtered_total (same filters, same RLS). */
export async function paymentsFilteredTotal(
  db: Db,
  f: PaymentFilters,
): Promise<{ amount: number; capped: boolean }> {
  const term = f.q ? safe(f.q) : "";
  const { data, error } = await db.rpc("payments_filtered_total", {
    p_q: term || undefined,
    p_project: f.project || undefined,
    p_mode: f.mode || undefined,
    p_type: f.type || undefined,
    p_from: f.from || undefined,
    p_to: f.to || undefined,
  });
  if (error) throw error;
  return { amount: Number(data ?? 0), capped: false };
}

export async function getPayment(db: Db, id: string): Promise<PaymentView> {
  const { data, error } = await db.from("payments").select(COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Payment not found.");
  return toPaymentDto(data as unknown as Row);
}

export async function bookingPayments(
  db: Db,
  bookingId: string,
): Promise<{ payments: PaymentView[]; summary: BookingPaymentSummary }> {
  const [list, totals] = await Promise.all([
    db
      .from("payments")
      .select(COLS)
      .eq("booking_id", bookingId)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100),
    db
      .from("booking_payment_totals")
      .select("payment_count, total_paid")
      .eq("booking_id", bookingId)
      .maybeSingle(),
  ]);
  if (list.error) throw list.error;
  if (totals.error) throw totals.error;
  return {
    payments: ((list.data ?? []) as unknown as Row[]).map(toPaymentDto),
    summary: {
      paymentCount: totals.data?.payment_count ?? 0,
      totalPaid: totals.data?.total_paid ?? 0,
    },
  };
}

/** Customer ledger (FR-ACC-002, §14 GET /customers/{id}/ledger): the SRS debit / credit columns. No balance (CD-2/CD-19). */
export const LEDGER_PAGE_SIZE = 100;

export async function customerLedger(
  db: Db,
  customerId: string,
  f: { page?: number; from?: string; to?: string; pageSize?: number } = {},
) {
  const size = f.pageSize ?? LEDGER_PAGE_SIZE;
  const page = Math.max(1, f.page ?? 1);
  const { data: cust, error: ce } = await db
    .from("customers")
    .select("id, name")
    .eq("id", customerId)
    .maybeSingle();
  if (ce) throw ce;
  if (!cust) throw new AppError(404, "NOT_FOUND", "Customer not found.");
  const start = (page - 1) * size;
  let eq = db
    .from("customer_ledger_running")
    .select("id, posted_at, entry_type, debit, credit, booking_id, source_id, running_balance", {
      count: "exact",
    })
    .eq("customer_id", customerId);
  if (f.from) eq = eq.gte("posted_at", f.from);
  if (f.to) eq = eq.lte("posted_at", `${f.to}T23:59:59.999Z`);
  const [entries, totals] = await Promise.all([
    eq
      .order("posted_at", { ascending: false })
      .order("id")
      .range(start, start + size - 1),
    db
      .from("customer_ledger_totals")
      .select("entry_count, total_debit, total_credit")
      .eq("customer_id", customerId)
      .maybeSingle(),
  ]);
  if (entries.error) throw entries.error;
  if (totals.error) throw totals.error;
  const rows = entries.data ?? [];
  const pids = rows.map((r) => r.source_id).filter((x): x is string => !!x);
  const pays = pids.length
    ? await db.from("payments").select(COLS).in("id", pids)
    : { data: [], error: null };
  if (pays.error) throw pays.error;
  const byId = new Map(((pays.data ?? []) as unknown as Row[]).map((p) => [p.id, toPaymentDto(p)]));
  const ledger: LedgerRow[] = rows.map((r) => {
    const p = r.source_id ? byId.get(r.source_id) : undefined;
    return {
      id: r.id ?? "",
      postedAt: r.posted_at ?? "",
      entryType: r.entry_type ?? "",
      debit: r.debit ?? 0,
      credit: r.credit ?? 0,
      bookingId: r.booking_id ?? "",
      paymentId: p?.id ?? null,
      paymentDate: p?.paymentDate ?? null,
      paymentTypeLabel: p?.paymentTypeLabel ?? null,
      paymentModeLabel: p?.paymentModeLabel ?? null,
      txnRef: p?.txnRef ?? null,
      projectName: p?.projectName ?? null,
      plotNo: p?.plotNo ?? null,
      runningBalance: r.running_balance ?? null,
    };
  });
  let t: LedgerTotals = {
    entryCount: totals.data?.entry_count ?? 0,
    totalDebit: totals.data?.total_debit ?? 0,
    totalCredit: totals.data?.total_credit ?? 0,
  };
  // With a date range the totals describe the RANGE (summed in integer paise over every matching entry, not just this page).
  if (f.from || f.to) {
    const all = await fetchAll((a, b) => {
      let r = db.from("customer_ledger").select("id, debit, credit").eq("customer_id", customerId);
      if (f.from) r = r.gte("posted_at", f.from);
      if (f.to) r = r.lte("posted_at", `${f.to}T23:59:59.999Z`);
      return r.order("id").range(a, b);
    });
    const p = (n: number | null) => Math.round(Number(n ?? 0) * 100);
    t = {
      entryCount: all.length,
      totalDebit: all.reduce((s, r) => s + p(r.debit), 0) / 100,
      totalCredit: all.reduce((s, r) => s + p(r.credit), 0) / 100,
    };
  }
  return {
    customer: { id: cust.id, name: cust.name },
    entries: ledger,
    totals: t,
    page,
    pageSize: size,
    total: entries.count ?? ledger.length,
  };
}

/** Active payment types and modes from the masters. EMPTY until the client supplies values (CD-4): recording is then disabled. */
export async function listPaymentOptions(
  db: Db,
): Promise<{ types: PaymentOption[]; modes: PaymentOption[] }> {
  const { data, error } = await db
    .from("master_items")
    .select("id, label, master_type, sort_order")
    .eq("is_active", true)
    .in("master_type", ["payment_type", "payment_mode"])
    .order("sort_order")
    .order("label");
  if (error) throw error;
  const pick = (t: string) =>
    (data ?? []).filter((m) => m.master_type === t).map((m) => ({ id: m.id, label: m.label }));
  return { types: pick("payment_type"), modes: pick("payment_mode") };
}

export const BOOKED_OPTION_LIMIT = 200;
/** Confirmed (booked) bookings a payment can be recorded against, newest first (the 200 most recent; `truncated` when more exist). */
export async function bookedBookingOptions(db: Db): Promise<Truncatable<BookingOption>> {
  const { data, error } = await db
    .from("bookings")
    .select("id, customer_id, customers(name), plots!inner(plot_no, projects(name))")
    .eq("status", "booked")
    .order("booked_at", { ascending: false })
    .limit(BOOKED_OPTION_LIMIT + 1);
  if (error) throw error;
  type R = {
    id: string;
    customer_id: string;
    customers: { name: string } | null;
    plots: { plot_no: string; projects: { name: string } | null } | null;
  };
  return withTruncation(
    ((data ?? []) as unknown as R[]).map((b) => ({
      id: b.id,
      customerId: b.customer_id,
      customerName: b.customers?.name ?? null,
      label: `${b.plots?.projects?.name ? `${b.plots.projects.name} · ` : ""}Plot ${b.plots?.plot_no ?? "—"} · ${b.customers?.name ?? "Customer not visible"}`,
    })),
    BOOKED_OPTION_LIMIT,
  );
}

export type RecordPaymentInput = {
  bookingId: string;
  customerId: string;
  amount: number;
  paymentTypeId: string;
  paymentModeId: string;
  txnRef?: string | null;
  paymentDate: string;
  idempotencyKey: string;
  instalmentId?: string | null;
};

/** The ONLY write path for money: one database function, one transaction (payment + ledger entry + audit). */
export async function recordPayment(
  db: Db,
  v: RecordPaymentInput,
): Promise<{ id: string; replayed: boolean; receiptId: string | null; receiptNo: string | null }> {
  const { data, error } = await db.rpc("rpc_record_payment", {
    p_booking_id: v.bookingId,
    p_customer_id: v.customerId,
    p_amount: v.amount,
    p_payment_type_id: v.paymentTypeId,
    p_payment_mode_id: v.paymentModeId,
    p_txn_ref: (v.txnRef ?? null) as string, // SQL NULL when absent (typegen cannot express a nullable argument)
    p_payment_date: v.paymentDate,
    p_idempotency_key: v.idempotencyKey,
    p_instalment_id: (v.instalmentId ?? null) as string, // SQL NULL when the payment is not an instalment payment
  });
  if (error) throw error;
  const r = data as {
    id: string;
    replayed: boolean;
    receipt_id: string | null;
    receipt_no: string | null;
  };
  return {
    id: r.id,
    replayed: r.replayed,
    receiptId: r.receipt_id ?? null,
    receiptNo: r.receipt_no ?? null,
  };
}

/** Customer picker for the global ledger (P21): at most 20 customers the caller can see (RLS), by name or phone. */
export async function ledgerCustomerSearch(
  db: Db,
  term: string,
): Promise<{ id: string; name: string; phone: string | null }[]> {
  const t = safe(term);
  if (!t) return [];
  const { data, error } = await db
    .from("customers")
    .select("id, name, phone")
    .or(`name.ilike."*${t}*",phone.ilike."*${t}*"`)
    .order("name")
    .order("id")
    .limit(20);
  if (error) throw error;
  return data ?? [];
}

export const RECEIPT_WORKLIST_LIMIT = 500;
/** Recent payments that have no receipt yet (recorded before receipts existed): the "Generate Receipt" worklist. Looks at the 500 newest payments (`truncated` when older ones exist). */
export async function paymentsWithoutReceipt(db: Db): Promise<Truncatable<PaymentView>> {
  const { data, error } = await db
    .from("payments")
    .select(COLS)
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .limit(RECEIPT_WORKLIST_LIMIT + 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  return withTruncation(
    rows.slice(0, RECEIPT_WORKLIST_LIMIT).map(toPaymentDto).filter((p) => !p.receiptId),
    RECEIPT_WORKLIST_LIMIT,
    rows.length > RECEIPT_WORKLIST_LIMIT,
  );
}

/** Reverse a recorded payment (G8, SEC-13): a compensating ledger entry; the payment and its receipt are never changed. Needs the action payment.reverse. */
export async function reversePayment(
  db: Db,
  paymentId: string,
  reason: string,
): Promise<{ id: string; replayed: boolean }> {
  const { data, error } = await db.rpc("rpc_reverse_payment", { p_payment_id: paymentId, p_reason: reason });
  if (error) throw error;
  return data as { id: string; replayed: boolean };
}
