import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CancellationBookingContext,
  CaseGatewayInfo,
  CaseListItem,
  CaseState,
  CaseView,
  GovernmentFeeView,
  OtherDeductionView,
  RefundPaymentView,
  RefundStatus,
  RefundView,
} from "@/lib/cancellations";
import { AppError } from "@/server/http/errors";
import { fetchAll, withTruncation } from "./fetch-all";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const CASE_PAGE_SIZE = 25;

const CASE_COLS =
  "id, booking_id, customer_id, plot_id, booking_status_at_open, origin, red_approval_id, state, reason, paid_manual, paid_gateway, paid_total, paid_count, commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount, total_deductions, refund_amount, shortfall_amount, initiated_by, initiated_at, approved_by, approved_at, approval_remark, executed_by, executed_at, withdrawn_by, withdrawn_at, withdrawn_reason";

type CaseRow = {
  id: string;
  booking_id: string;
  customer_id: string;
  plot_id: string;
  booking_status_at_open: string;
  origin: string;
  red_approval_id: string | null;
  state: string;
  reason: string;
  paid_manual: number;
  paid_gateway: number;
  paid_total: number;
  paid_count: number;
  commission_amount: number;
  commission_reason: string | null;
  gst_applicable: boolean;
  gst_rate: number | null;
  gst_base_amount: number | null;
  gst_amount: number;
  total_deductions: number;
  refund_amount: number | null;
  shortfall_amount: number | null;
  initiated_by: string;
  initiated_at: string;
  approved_by: string | null;
  approved_at: string | null;
  approval_remark: string | null;
  executed_by: string | null;
  executed_at: string | null;
  withdrawn_by: string | null;
  withdrawn_at: string | null;
  withdrawn_reason: string | null;
};

type Ctx = {
  customerName: string | null;
  projectName: string | null;
  plotNo: string | null;
  plotStatus: string | null;
  bookingStatus: string | null;
};
type BookingRow = {
  id: string;
  status: string;
  customers: { name: string } | null;
  plots: { plot_no: string; status: string; projects: { name: string } | null } | null;
};

/** Plain lookups (no composite-FK embeds): booking / customer / plot context for a set of bookings. */
async function bookingContext(db: Db, ids: string[]): Promise<Map<string, Ctx>> {
  const out = new Map<string, Ctx>();
  if (!ids.length) return out;
  const { data, error } = await db
    .from("bookings")
    .select("id, status, customers(name), plots(plot_no, status, projects(name))")
    .in("id", [...new Set(ids)]);
  if (error) throw error;
  for (const b of (data ?? []) as unknown as BookingRow[])
    out.set(b.id, {
      customerName: b.customers?.name ?? null,
      projectName: b.plots?.projects?.name ?? null,
      plotNo: b.plots?.plot_no ?? null,
      plotStatus: b.plots?.status ?? null,
      bookingStatus: b.status,
    });
  return out;
}

async function userNames(db: Db, ids: (string | null)[]): Promise<Map<string, string>> {
  const set = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, string>();
  if (!set.length) return out;
  const { data } = await db.from("users").select("id, full_name").in("id", set);
  for (const u of data ?? []) out.set(u.id, u.full_name);
  return out;
}

/** created, pending AND needs_review all block Cancel & Release (the database enforces it; this only drives the UI). Readable only with online_payments access (the Super Admin always). */
export async function gatewayInfo(db: Db, bookingId: string): Promise<CaseGatewayInfo> {
  const { data, error } = await db
    .from("pg_transactions")
    .select("status")
    .eq("booking_id", bookingId)
    .in("status", ["created", "pending", "needs_review"]);
  if (error) return { inFlight: 0, needsReview: 0 };
  const rows = data ?? [];
  return {
    inFlight: rows.filter((r) => r.status === "created" || r.status === "pending").length,
    needsReview: rows.filter((r) => r.status === "needs_review").length,
  };
}

type CaseListRow = {
  id: string | null;
  booking_id: string | null;
  customer_id: string | null;
  booking_status_at_open: string | null;
  origin: string | null;
  state: string | null;
  paid_total: number | null;
  total_deductions: number | null;
  refund_amount: number | null;
  shortfall_amount: number | null;
  initiated_at: string | null;
  executed_at: string | null;
  customer_name: string | null;
  plot_no: string | null;
  project_id: string | null;
  project_name: string | null;
  refunded_amount: number | null;
  remaining_amount: number | null;
  refund_status: string | null;
  last_refund_on: string | null;
};

const toListItem = (r: CaseListRow): CaseListItem => ({
  id: r.id ?? "",
  bookingId: r.booking_id ?? "",
  customerId: r.customer_id ?? "",
  customerName: r.customer_name,
  projectId: r.project_id,
  projectName: r.project_name,
  plotNo: r.plot_no,
  state: r.state as CaseState,
  bookingStatusAtOpen: r.booking_status_at_open as "reserved" | "booked",
  origin: r.origin as "manual" | "emi_red",
  paidTotal: r.paid_total ?? 0,
  totalDeductions: r.total_deductions ?? 0,
  refundAmount: r.refund_amount,
  shortfallAmount: r.shortfall_amount,
  initiatedAt: r.initiated_at ?? "",
  executedAt: r.executed_at,
  refundStatus: (r.refund_status as RefundStatus | null) ?? null,
  refundedAmount: r.refunded_amount,
  remainingAmount: r.remaining_amount,
  lastRefundOn: r.last_refund_on,
});

/** Only characters that are harmless inside a PostgREST filter value / LIKE pattern. */
const safeTerm = (x: string) => x.replace(/[^A-Za-z0-9._ -]/g, "").trim();

const LIST_COLS =
  "id, booking_id, customer_id, booking_status_at_open, origin, state, paid_total, total_deductions, refund_amount, shortfall_amount, initiated_at, executed_at, customer_name, plot_no, project_id, project_name, refunded_amount, remaining_amount, refund_status, last_refund_on";

export type CaseListFilters = {
  state?: string;
  project?: string;
  q?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize?: number;
};

/** Cancellation cases list: filters, ordering and paging run in SQL over the security_invoker view cancellation_case_list (refund status derived from cancellation_refund_summary). */
export async function listCases(db: Db, f: CaseListFilters) {
  const size = f.pageSize ?? CASE_PAGE_SIZE;
  let q = db.from("cancellation_case_list").select(LIST_COLS, { count: "exact" });
  if (f.state) q = q.eq("state", f.state);
  if (f.project) q = q.eq("project_id", f.project);
  if (f.q && safeTerm(f.q)) q = q.ilike("customer_name", `%${safeTerm(f.q)}%`);
  if (f.from) q = q.gte("initiated_at", f.from);
  if (f.to) q = q.lte("initiated_at", `${f.to}T23:59:59.999Z`);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q
    .order("initiated_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  return {
    cases: ((data ?? []) as unknown as CaseListRow[]).map(toListItem),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

export type RefundListFilters = {
  status?: string;
  project?: string;
  q?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize?: number;
};

/** Refunds (P19): COMPLETED cases only (the only ones with a refund to pay), newest Cancel & Release first. Totals are over ALL matching rows. */
export async function listRefunds(db: Db, f: RefundListFilters) {
  const size = f.pageSize ?? CASE_PAGE_SIZE;
  const base = () => {
    let q = db.from("cancellation_case_list").select(LIST_COLS, { count: "exact" }).eq("state", "completed");
    if (f.status) q = q.eq("refund_status", f.status);
    if (f.project) q = q.eq("project_id", f.project);
    if (f.q && safeTerm(f.q)) q = q.ilike("customer_name", `%${safeTerm(f.q)}%`);
    if (f.from) q = q.gte("executed_at", f.from);
    if (f.to) q = q.lte("executed_at", `${f.to}T23:59:59.999Z`);
    return q;
  };
  const start = (f.page - 1) * size;
  const [page, sums] = await Promise.all([
    base()
      .order("executed_at", { ascending: false })
      .order("id")
      .range(start, start + size - 1),
    fetchAll((a, b) => {
      let q = db
        .from("cancellation_case_list")
        .select("id, approved_refund_amount, refunded_amount, remaining_amount")
        .eq("state", "completed");
      if (f.status) q = q.eq("refund_status", f.status);
      if (f.project) q = q.eq("project_id", f.project);
      if (f.q && safeTerm(f.q)) q = q.ilike("customer_name", `%${safeTerm(f.q)}%`);
      if (f.from) q = q.gte("executed_at", f.from);
      if (f.to) q = q.lte("executed_at", `${f.to}T23:59:59.999Z`);
      return q.order("id").range(a, b);
    }),
  ]);
  if (page.error) throw page.error;
  const paise = (n: number | null) => Math.round(Number(n ?? 0) * 100);
  const sum = (k: "approved_refund_amount" | "refunded_amount" | "remaining_amount") =>
    sums.reduce((t, r) => t + paise(r[k]), 0) / 100;
  return {
    refunds: ((page.data ?? []) as unknown as CaseListRow[]).map(toListItem).map((c) => ({
      ...c,
      approvedAmount: c.refundAmount ?? 0,
    })),
    total: page.count ?? 0,
    page: f.page,
    pageSize: size,
    totals: {
      approved: sum("approved_refund_amount"),
      refunded: sum("refunded_amount"),
      remaining: sum("remaining_amount"),
    },
  };
}

export async function getCase(
  db: Db,
  id: string,
): Promise<{ case: CaseView; gateway: CaseGatewayInfo; refund: RefundView | null }> {
  const { data, error } = await db
    .from("cancellation_cases")
    .select(CASE_COLS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Cancellation case not found.");
  const r = data as unknown as CaseRow;
  const [fees, others, ctx, names, gateway] = await Promise.all([
    db
      .from("cancellation_government_fees")
      .select("id, amount, description, reference")
      .eq("case_id", id)
      .order("amount", { ascending: false })
      .order("id"),
    db
      .from("cancellation_other_deductions")
      .select("id, amount, reason")
      .eq("case_id", id)
      .order("amount", { ascending: false })
      .order("id"),
    bookingContext(db, [r.booking_id]),
    userNames(db, [r.initiated_by, r.approved_by, r.executed_by, r.withdrawn_by]),
    gatewayInfo(db, r.booking_id),
  ]);
  if (fees.error) throw fees.error;
  if (others.error) throw others.error;
  const c = ctx.get(r.booking_id);
  const view: CaseView = {
    id: r.id,
    bookingId: r.booking_id,
    customerId: r.customer_id,
    customerName: c?.customerName ?? null,
    projectName: c?.projectName ?? null,
    plotId: r.plot_id,
    plotNo: c?.plotNo ?? null,
    plotStatus: c?.plotStatus ?? null,
    bookingStatus: c?.bookingStatus ?? null,
    bookingStatusAtOpen: r.booking_status_at_open as "reserved" | "booked",
    origin: r.origin as "manual" | "emi_red",
    redApprovalId: r.red_approval_id,
    state: r.state as CaseState,
    reason: r.reason,
    paidManual: r.paid_manual,
    paidGateway: r.paid_gateway,
    paidTotal: r.paid_total,
    paidCount: r.paid_count,
    commissionAmount: r.commission_amount,
    commissionReason: r.commission_reason,
    gstApplicable: r.gst_applicable,
    gstRate: r.gst_rate,
    gstBaseAmount: r.gst_base_amount,
    gstAmount: r.gst_amount,
    governmentFees: (fees.data ?? []).map((f): GovernmentFeeView => ({
      id: f.id,
      amount: f.amount,
      description: f.description,
      reference: f.reference,
    })),
    otherDeductions: (others.data ?? []).map((o): OtherDeductionView => ({
      id: o.id,
      amount: o.amount,
      reason: o.reason,
    })),
    totalDeductions: r.total_deductions,
    refundAmount: r.refund_amount,
    shortfallAmount: r.shortfall_amount,
    initiatedByName: names.get(r.initiated_by) ?? null,
    initiatedAt: r.initiated_at,
    approvedByName: r.approved_by ? (names.get(r.approved_by) ?? null) : null,
    approvedAt: r.approved_at,
    approvalRemark: r.approval_remark,
    executedByName: r.executed_by ? (names.get(r.executed_by) ?? null) : null,
    executedAt: r.executed_at,
    withdrawnByName: r.withdrawn_by ? (names.get(r.withdrawn_by) ?? null) : null,
    withdrawnAt: r.withdrawn_at,
    withdrawnReason: r.withdrawn_reason,
  };
  const refund = view.state === "completed" ? await getRefund(db, id) : null;
  return { case: view, gateway, refund };
}

/** Approved / refunded / remaining / derived status + the history of parts. Everything comes from the database view and the append-only rows. */
export async function getRefund(db: Db, caseId: string): Promise<RefundView | null> {
  const [sum, parts] = await Promise.all([
    db
      .from("cancellation_refund_summary")
      .select(
        "approved_refund_amount, refunded_amount, remaining_amount, refund_status, refund_payment_count",
      )
      .eq("case_id", caseId)
      .maybeSingle(),
    db
      .from("refund_payments")
      .select("id, amount, paid_on, reference, recorded_by, recorded_at")
      .eq("case_id", caseId)
      .order("recorded_at", { ascending: true })
      .order("id"),
  ]);
  if (sum.error) throw sum.error;
  if (parts.error) throw parts.error;
  const s = sum.data;
  if (!s || s.refund_status === null) return null;
  const rows = parts.data ?? [];
  const names = await userNames(
    db,
    rows.map((r) => r.recorded_by),
  );
  return {
    approved: s.approved_refund_amount ?? 0,
    refunded: s.refunded_amount ?? 0,
    remaining: s.remaining_amount ?? 0,
    status: s.refund_status as RefundStatus,
    count: s.refund_payment_count ?? 0,
    payments: rows.map((r): RefundPaymentView => ({
      id: r.id,
      amount: r.amount,
      paidOn: r.paid_on,
      reference: r.reference,
      recordedByName: names.get(r.recorded_by) ?? null,
      recordedAt: r.recorded_at,
    })),
  };
}

/** Everything the "Open cancellation" form shows about the booking (display only: the database re-reads the amount paid itself). */
export async function cancellationBookingContext(
  db: Db,
  bookingId: string,
): Promise<CancellationBookingContext> {
  const ctx = (await bookingContext(db, [bookingId])).get(bookingId);
  if (!ctx) throw new AppError(404, "NOT_FOUND", "Booking not found.");
  const [paid, open, red, linked, gateway] = await Promise.all([
    db
      .from("booking_payment_totals")
      .select("payment_count, total_paid")
      .eq("booking_id", bookingId)
      .maybeSingle(),
    db
      .from("cancellation_cases")
      .select("id")
      .eq("booking_id", bookingId)
      .in("state", ["awaiting_approval", "on_hold", "approved"])
      .maybeSingle(),
    db
      .from("emi_red_approvals")
      .select("id, decided_at, remark")
      .eq("booking_id", bookingId)
      .eq("decision", "approved")
      .order("decided_at", { ascending: false }),
    db
      .from("cancellation_cases")
      .select("red_approval_id")
      .eq("booking_id", bookingId)
      .neq("state", "withdrawn")
      .not("red_approval_id", "is", null),
    gatewayInfo(db, bookingId),
  ]);
  const used = new Set((linked.data ?? []).map((l) => l.red_approval_id));
  return {
    bookingId,
    customerName: ctx.customerName,
    projectName: ctx.projectName,
    plotNo: ctx.plotNo,
    status: ctx.bookingStatus ?? "",
    amountPaid: paid.data?.total_paid ?? 0,
    paymentCount: paid.data?.payment_count ?? 0,
    openCaseId: open.data?.id ?? null,
    redApprovals: (red.data ?? [])
      .filter((r) => !used.has(r.id))
      .map((r) => ({ id: r.id, decidedAt: r.decided_at, remark: r.remark })),
    gateway,
  };
}

export const CANCELLABLE_OPTION_LIMIT = 200;
/**
 * Bookings that can start a cancellation (reserved or booked), newest first; `truncated` when more than the limit exist. A booking that
 * already has an open case is flagged (`openCaseId`) so the picker can say so up front; the database still refuses a second case.
 */
export async function cancellableBookingOptions(db: Db) {
  const { data, error } = await db
    .from("bookings")
    .select("id, status, customers(name, phone), plots!inner(plot_no, projects(name))")
    .in("status", ["reserved", "booked"])
    .order("created_at", { ascending: false })
    .limit(CANCELLABLE_OPTION_LIMIT + 1);
  if (error) throw error;
  type R = {
    id: string;
    status: string;
    customers: { name: string; phone: string | null } | null;
    plots: { plot_no: string; projects: { name: string } | null } | null;
  };
  const rows = (data ?? []) as unknown as R[];
  const open = new Map<string, string>();
  if (rows.length) {
    const { data: cases, error: e2 } = await db
      .from("cancellation_cases")
      .select("id, booking_id")
      .in(
        "booking_id",
        rows.slice(0, CANCELLABLE_OPTION_LIMIT).map((b) => b.id),
      )
      .in("state", ["awaiting_approval", "on_hold", "approved"]);
    if (e2) throw e2;
    for (const c of cases ?? []) open.set(c.booking_id, c.id);
  }
  return withTruncation(
    rows.map((b) => {
      const status = b.status === "booked" ? "Booked" : "Reserved";
      const customer = b.customers?.name ?? "Customer not visible";
      const where = `${b.plots?.projects?.name ? `${b.plots.projects.name} · ` : ""}Plot ${b.plots?.plot_no ?? "—"}`;
      return {
        id: b.id,
        label: `${where} · ${customer} · ${status}`,
        title: where,
        hint: `${customer} · ${status}${open.has(b.id) ? " · Case already open" : ""}`,
        keywords: b.customers?.phone ?? "",
        openCaseId: open.get(b.id) ?? null,
      };
    }),
    CANCELLABLE_OPTION_LIMIT,
  );
}

export type OpenCaseInput = {
  bookingId: string;
  reason: string;
  commissionAmount: number;
  commissionReason?: string | null;
  gstApplicable: boolean;
  gstRate?: number | null;
  gstBaseAmount?: number | null;
  gstAmount: number;
  governmentFees: { amount: number; description: string; reference?: string | null }[];
  otherDeductions: { amount: number; reason: string }[];
  redApprovalId?: string | null;
  idempotencyKey: string;
};

type Result = { id: string; state: CaseState; replayed: boolean };

/** The database decides everything (Super Admin, booking state, amount paid, calculation, hold); this only calls it. */
export async function openCase(db: Db, v: OpenCaseInput) {
  const { data, error } = await db.rpc("rpc_open_cancellation_case", {
    p_booking_id: v.bookingId,
    p_reason: v.reason,
    p_commission_amount: v.commissionAmount,
    p_commission_reason: (v.commissionReason ?? null) as string,
    p_gst_applicable: v.gstApplicable,
    p_gst_rate: (v.gstRate ?? null) as number,
    p_gst_base_amount: (v.gstBaseAmount ?? null) as number,
    p_gst_amount: v.gstAmount,
    p_fees: v.governmentFees.map((f) => ({
      amount: f.amount,
      description: f.description,
      reference: f.reference ?? null,
    })),
    p_others: v.otherDeductions,
    p_red_approval_id: (v.redApprovalId ?? null) as string,
    p_idempotency_key: v.idempotencyKey,
  });
  if (error) throw error;
  return data as unknown as Result & {
    refund_amount: number | null;
    shortfall_amount: number | null;
  };
}

export async function approveCase(db: Db, id: string, remark?: string | null) {
  const { data, error } = await db.rpc("rpc_approve_cancellation_case", {
    p_case_id: id,
    p_remark: (remark ?? null) as string,
  });
  if (error) throw error;
  return data as unknown as Result;
}

export async function withdrawCase(db: Db, id: string, reason: string) {
  const { data, error } = await db.rpc("rpc_withdraw_cancellation_case", {
    p_case_id: id,
    p_reason: reason,
  });
  if (error) throw error;
  return data as unknown as Result;
}

/** Cancel & Release: ONE database transaction (booking cancelled, plot Available, case completed, audit event). */
export async function cancelAndRelease(db: Db, id: string) {
  const { data, error } = await db.rpc("rpc_cancel_and_release", { p_case_id: id });
  if (error) throw error;
  return data as unknown as Result;
}

/** Record ONE refund part: a single database transaction (part + ledger Debit + audit). Super Admin, or a role holding cancellation.record_refund. */
export async function recordRefundPayment(
  db: Db,
  id: string,
  input: { amount: number; paidOn: string; reference?: string | null; idempotencyKey: string },
) {
  const { data, error } = await db.rpc("rpc_record_refund_payment", {
    p_case_id: id,
    p_amount: input.amount,
    p_paid_on: input.paidOn,
    p_reference: (input.reference ?? null) as string,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw error;
  return data as unknown as {
    id: string;
    replayed: boolean;
    case_id: string;
    amount: number;
    refunded_amount: number;
    remaining_amount: number;
    refund_status?: RefundStatus;
  };
}
