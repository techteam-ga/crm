import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  EmiAmountsView,
  EmiColour,
  EmiHealthView,
  EmiListItem,
  InstalmentStatus,
  InstalmentView,
  PlotEmiIndicator,
  RedApprovalView,
  ScheduleBookingOption,
} from "@/lib/emi";
import { combinePlotEmi } from "@/lib/emi";
import { AppError } from "@/server/http/errors";
import { fetchAll, withTruncation, type Truncatable } from "./fetch-all";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const EMI_PAGE_SIZE = 25;

const toHealth = (r: {
  booking_id: string | null;
  customer_id: string | null;
  instalment_count: number | null;
  missed_total: number | null;
  missed_run: number | null;
  colour: string | null;
}): EmiHealthView => ({
  bookingId: r.booking_id ?? "",
  customerId: r.customer_id ?? "",
  instalmentCount: r.instalment_count ?? 0,
  missedTotal: r.missed_total ?? 0,
  missedRun: r.missed_run ?? 0,
  colour: (r.colour as EmiColour | null) ?? null,
});

const toAmounts = (r: {
  booking_id: string | null;
  instalment_count: number | null;
  scheduled_total: number | null;
  paid_amount: number | null;
  unpaid_amount: number | null;
  overdue_amount: number | null;
  overdue_count: number | null;
  next_due_date: string | null;
  is_closed: boolean | null;
}): EmiAmountsView => ({
  bookingId: r.booking_id ?? "",
  instalmentCount: r.instalment_count ?? 0,
  scheduledTotal: r.scheduled_total ?? 0,
  paidAmount: r.paid_amount ?? 0,
  unpaidAmount: r.unpaid_amount ?? 0,
  overdueAmount: r.overdue_amount ?? 0,
  overdueCount: r.overdue_count ?? 0,
  nextDueDate: r.next_due_date ?? null,
  isClosed: !!r.is_closed,
});
const AMOUNT_COLS =
  "booking_id, instalment_count, scheduled_total, paid_amount, unpaid_amount, overdue_amount, overdue_count, next_due_date, is_closed";

type EmiListRow = {
  booking_id: string | null;
  customer_id: string | null;
  instalment_count: number | null;
  missed_total: number | null;
  missed_run: number | null;
  colour: string | null;
  scheduled_total: number | null;
  paid_amount: number | null;
  unpaid_amount: number | null;
  overdue_amount: number | null;
  overdue_count: number | null;
  next_due_date: string | null;
  is_closed: boolean | null;
  customer_name: string | null;
  plot_no: string | null;
  project_name: string | null;
};
const EMI_LIST_COLS =
  "booking_id, customer_id, instalment_count, missed_total, missed_run, colour, scheduled_total, paid_amount, unpaid_amount, overdue_amount, overdue_count, next_due_date, is_closed, customer_name, plot_no, project_name";
const toListItem = (r: EmiListRow): EmiListItem => ({
  ...toHealth(r),
  customerName: r.customer_name,
  projectName: r.project_name,
  plotNo: r.plot_no,
  amounts: toAmounts({ ...r, instalment_count: r.instalment_count }),
});

/**
 * EMI list (Table 14 P16): one row per booking WITH a schedule, with the SRS colour derived by the database from the facts.
 * Filters (colour, project, customer name) and paging run IN SQL over the security_invoker view booking_emi_list; the operational due-date
 * filter (existing 3C facts: an instalment not fully paid and due inside the range) runs in SQL via the SECURITY INVOKER rpc emi_list_due.
 * No balance, no price.
 */
export async function listEmi(
  db: Db,
  f: {
    colour?: string;
    project?: string;
    q?: string;
    dueFrom?: string;
    dueTo?: string;
    page: number;
    pageSize?: number;
  },
) {
  const size = f.pageSize ?? EMI_PAGE_SIZE;
  const term = (f.q ?? "").replace(/[^A-Za-z0-9._ -]/g, "").trim();
  const filtered = <T>(q: T): T => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let r: any = q;
    if (f.colour === "review") r = r.is("colour", null);
    else if (f.colour) r = r.eq("colour", f.colour);
    if (f.project) r = r.eq("project_id", f.project);
    if (term) r = r.ilike("customer_name", `%${term}%`);
    return r as T;
  };
  const order = <T>(q: T): T =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (q as any)
      .order("missed_total", { ascending: false })
      .order("customer_name", { ascending: true })
      .order("booking_id");
  const start = (f.page - 1) * size;
  // The due-date filter (an unpaid instalment due inside the range) runs in SQL too: emi_list_due (SECURITY INVOKER, migration 20270530110000).
  const source =
    f.dueFrom || f.dueTo
      ? db
          .rpc("emi_list_due", { p_due_from: f.dueFrom, p_due_to: f.dueTo }, { count: "exact" })
          .select(EMI_LIST_COLS)
      : db.from("booking_emi_list").select(EMI_LIST_COLS, { count: "exact" });
  const { data, count, error } = await order(filtered(source)).range(start, start + size - 1);
  if (error) throw error;
  return {
    items: ((data ?? []) as unknown as EmiListRow[]).map(toListItem),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

export async function getSchedule(db: Db, bookingId: string) {
  const [inst, health, amt] = await Promise.all([
    db
      .from("emi_instalment_state")
      .select(
        "id, booking_id, customer_id, seq, due_date, amount, paid_amount, remaining_amount, status, is_missed, paid_on_time, is_closed",
      )
      .eq("booking_id", bookingId)
      .order("seq"),
    db
      .from("booking_emi_health")
      .select("booking_id, customer_id, instalment_count, missed_total, missed_run, colour")
      .eq("booking_id", bookingId)
      .maybeSingle(),
    db.from("booking_emi_amounts").select(AMOUNT_COLS).eq("booking_id", bookingId).maybeSingle(),
  ]);
  if (inst.error) throw inst.error;
  if (health.error) throw health.error;
  if (amt.error) throw amt.error;
  const instalments: InstalmentView[] = (inst.data ?? []).map((r) => ({
    id: r.id ?? "",
    bookingId: r.booking_id ?? "",
    customerId: r.customer_id ?? "",
    seq: r.seq ?? 0,
    dueDate: r.due_date ?? "",
    amount: r.amount ?? 0,
    paidAmount: r.paid_amount ?? 0,
    remainingAmount: r.remaining_amount ?? 0,
    status: (r.status ?? "pending") as InstalmentStatus,
    isMissed: !!r.is_missed,
    paidOnTime: r.paid_on_time ?? null,
    isClosed: !!r.is_closed,
  }));
  return {
    instalments,
    health: health.data ? toHealth(health.data) : null,
    amounts: amt.data ? toAmounts(amt.data) : null,
  };
}

export const SCHEDULE_OPTION_LIMIT = 200;
/** Confirmed EMI-plan bookings that have no schedule yet (the only bookings a schedule can be created for). `truncated`: more than the limit were looked at. */
export async function scheduleBookingOptions(db: Db): Promise<Truncatable<ScheduleBookingOption>> {
  const { data, error } = await db
    .from("bookings")
    .select("id, customer_id, customers(name), plots!inner(plot_no, projects(name))")
    .eq("status", "booked")
    .eq("payment_plan", "emi")
    .order("booked_at", { ascending: false })
    .limit(SCHEDULE_OPTION_LIMIT + 1);
  if (error) throw error;
  const more = (data ?? []).length > SCHEDULE_OPTION_LIMIT;
  const have = await fetchAll((from, to) =>
    db
      .from("emi_instalments")
      .select("booking_id")
      .eq("seq", 1)
      .order("booking_id")
      .range(from, to),
  );
  const taken = new Set(have.map((h) => h.booking_id));
  type R = {
    id: string;
    customer_id: string;
    customers: { name: string } | null;
    plots: { plot_no: string; projects: { name: string } | null } | null;
  };
  return withTruncation(
    ((data ?? []) as unknown as R[])
      .slice(0, SCHEDULE_OPTION_LIMIT)
      .filter((b) => !taken.has(b.id))
      .map((b) => ({
        id: b.id,
        customerId: b.customer_id,
        label: `${b.plots?.projects?.name ? `${b.plots.projects.name} · ` : ""}Plot ${b.plots?.plot_no ?? "—"} · ${b.customers?.name ?? "Customer not visible"}`,
      })),
    SCHEDULE_OPTION_LIMIT,
    more,
  );
}

export async function createSchedule(
  db: Db,
  v: {
    bookingId: string;
    customerId: string;
    instalments: { seq: number; dueDate: string; amount: number }[];
  },
) {
  const { data, error } = await db.rpc("rpc_create_emi_schedule", {
    p_booking_id: v.bookingId,
    p_customer_id: v.customerId,
    p_instalments: v.instalments,
  });
  if (error) throw error;
  const r = data as { count: number; replayed: boolean };
  return { count: r.count, replayed: r.replayed };
}

type RedRow = {
  id: string;
  booking_id: string;
  customer_id: string;
  requested_at: string;
  requested_for_date: string;
  decision: string;
  decided_at: string | null;
  remark: string | null;
  customers: { name: string } | null;
  bookings: {
    status: string;
    plots: { plot_no: string; projects: { name: string } | null } | null;
  } | null;
};

export const RED_PAGE_SIZE = 25;

export async function listRedApprovals(
  db: Db,
  f: {
    decision?: "pending" | "approved" | "rejected";
    q?: string;
    project?: string;
    /** requested-for date range */
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<{ items: RedApprovalView[]; total: number; page: number; pageSize: number }> {
  const size = f.pageSize ?? RED_PAGE_SIZE;
  const page = f.page ?? 1;
  const term = (f.q ?? "").replace(/[^A-Za-z0-9._ -]/g, "").trim();
  // The embeds become INNER only when the matching filter is active, so the filter removes rows instead of nulling the embed.
  const cust = term ? "customers!inner(name)" : "customers(name)";
  const book = f.project
    ? "bookings!inner(status, plots!inner(plot_no, project_id, projects(name)))"
    : "bookings(status, plots(plot_no, projects(name)))";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = db
    .from("emi_red_approvals")
    .select(
      `id, booking_id, customer_id, requested_at, requested_for_date, decision, decided_at, remark, ${cust}, ${book}`,
      { count: "exact" },
    );
  if (f.decision) q = q.eq("decision", f.decision);
  if (term) q = q.ilike("customers.name", `%${term}%`);
  if (f.project) q = q.eq("bookings.plots.project_id", f.project);
  if (f.from) q = q.gte("requested_for_date", f.from);
  if (f.to) q = q.lte("requested_for_date", f.to);
  const start = (page - 1) * size;
  const { data, count, error } = await q
    .order("requested_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as RedRow[];
  // the live / completed cancellation case that backs each approval (visible to the Super Admin and finance viewers; empty otherwise)
  const linked = rows.length
    ? await db
        .from("cancellation_cases")
        .select("id, state, red_approval_id")
        .in(
          "red_approval_id",
          rows.map((r) => r.id),
        )
        .neq("state", "withdrawn")
    : { data: [] as { id: string; state: string; red_approval_id: string | null }[] };
  const byRed = new Map((linked.data ?? []).map((c) => [c.red_approval_id, c]));
  const items = rows.map((r) => ({
    id: r.id,
    bookingId: r.booking_id,
    customerId: r.customer_id,
    customerName: r.customers?.name ?? null,
    projectName: r.bookings?.plots?.projects?.name ?? null,
    plotNo: r.bookings?.plots?.plot_no ?? null,
    requestedAt: r.requested_at,
    requestedForDate: r.requested_for_date,
    decision: r.decision as RedApprovalView["decision"],
    decidedAt: r.decided_at,
    remark: r.remark,
    bookingStatus: r.bookings?.status ?? null,
    caseId: byRed.get(r.id)?.id ?? null,
    caseState: byRed.get(r.id)?.state ?? null,
  }));
  return { items, total: count ?? 0, page, pageSize: size };
}

/** The database decides (action permission, scope, state); this only calls it. Approval stops at 'approved' — 3D owns the release. */
export async function decideRed(
  db: Db,
  id: string,
  decision: "approved" | "rejected",
  remark: string,
) {
  const { data, error } = await db.rpc("rpc_decide_emi_red", {
    p_request_id: id,
    p_decision: decision,
    p_remark: remark,
  });
  if (error) throw error;
  const r = data as { id: string; decision: string; replayed: boolean };
  if (!r) throw new AppError(500, "INTERNAL", "Something went wrong.");
  return { id: r.id, decision: r.decision, replayed: r.replayed };
}

/**
 * FR-EMI-005: the EMI health beside each plot. Reads ONLY existing authoritative, RLS-scoped data through the caller's own client: the plot's booking
 * (status booked, EMI plan), then `booking_emi_health` and `booking_emi_amounts`. Visibility is therefore exactly the caller's existing booking and EMI
 * visibility: a role that cannot see the EMI rows simply gets no indicator (the plot itself is unaffected). A cancelled or released booking has none.
 * Nothing is calculated here or in the browser.
 */
export async function plotEmiIndicators(
  db: Db,
  plotIds: string[],
): Promise<Record<string, PlotEmiIndicator>> {
  const out: Record<string, PlotEmiIndicator> = {};
  for (let i = 0; i < plotIds.length; i += 100) {
    const bk = await db
      .from("bookings")
      .select("id, plot_id")
      .in("plot_id", plotIds.slice(i, i + 100))
      .eq("status", "booked")
      .eq("payment_plan", "emi");
    if (bk.error) throw bk.error;
    const bookings = (bk.data ?? []).map((b) => ({ id: b.id, plotId: b.plot_id }));
    if (bookings.length === 0) continue;
    const ids = bookings.map((b) => b.id);
    const [health, amt] = await Promise.all([
      db
        .from("booking_emi_health")
        .select("booking_id, customer_id, instalment_count, missed_total, missed_run, colour")
        .in("booking_id", ids),
      db.from("booking_emi_amounts").select(AMOUNT_COLS).in("booking_id", ids),
    ]);
    if (health.error) throw health.error;
    if (amt.error) throw amt.error;
    Object.assign(
      out,
      combinePlotEmi(bookings, (health.data ?? []).map(toHealth), (amt.data ?? []).map(toAmounts)),
    );
  }
  return out;
}
