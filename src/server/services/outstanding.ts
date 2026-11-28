import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OutstandingFilters, OutstandingRow, OutstandingTotals } from "@/lib/outstanding";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const OUTSTANDING_PAGE_SIZE = 25;

const COLS =
  "booking_id, customer_id, customer_name, project_id, project_name, plot_no, payment_plan, total_price, total_paid, penalty_total, outstanding, next_due_date, is_overdue, overdue_amount";

/** Only characters that are harmless inside a PostgREST filter value / LIKE pattern. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim();

type Row = {
  booking_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  project_id: string | null;
  project_name: string | null;
  plot_no: string | null;
  payment_plan: string | null;
  total_price: number | null;
  total_paid: number | null;
  penalty_total: number | null;
  outstanding: number | null;
  next_due_date: string | null;
  is_overdue: boolean | null;
  overdue_amount: number | null;
};

export const toOutstandingDto = (r: Row): OutstandingRow => ({
  bookingId: r.booking_id ?? "",
  customerId: r.customer_id,
  customerName: r.customer_name,
  projectId: r.project_id,
  projectName: r.project_name,
  plotNo: r.plot_no,
  paymentPlan: r.payment_plan === "emi" || r.payment_plan === "full" ? r.payment_plan : null,
  totalPrice: r.total_price,
  totalPaid: r.total_paid ?? 0,
  penaltyTotal: r.penalty_total ?? 0,
  outstanding: r.outstanding,
  nextDueDate: r.next_due_date,
  isOverdue: r.is_overdue === true,
  overdueAmount: r.overdue_amount ?? 0,
});

/** The same filters for the list, the count and the totals, so they can never disagree. All of them run IN SQL over the security_invoker view. */
function filtered<T>(q: T, f: OutstandingFilters): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let r: any = q;
  if (f.project) r = r.eq("project_id", f.project);
  const term = f.q ? safe(f.q) : "";
  if (term) r = r.ilike("customer_name", `%${term}%`);
  if (f.from) r = r.gte("next_due_date", f.from);
  if (f.to) r = r.lte("next_due_date", f.to);
  if (f.state === "overdue") r = r.eq("is_overdue", true);
  else if (f.state !== "all") r = r.gt("outstanding", 0); // default: only bookings that still owe money
  return r as T;
}

export async function listOutstanding(
  db: Db,
  f: OutstandingFilters & { page: number; pageSize?: number },
) {
  const size = f.pageSize ?? OUTSTANDING_PAGE_SIZE;
  const start = (f.page - 1) * size;
  const { data, count, error } = await filtered(
    db.from("booking_outstanding").select(COLS, { count: "exact" }),
    f,
  )
    .order("is_overdue", { ascending: false })
    .order("next_due_date", { ascending: true, nullsFirst: false })
    .order("booking_id")
    .range(start, start + size - 1);
  if (error) throw error;
  return {
    items: ((data ?? []) as unknown as Row[]).map(toOutstandingDto),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

/** Totals over EVERY row matching the filters (not just the page): the SECURITY INVOKER SQL aggregate outstanding_totals (same filters, same RLS). */
export async function outstandingTotals(db: Db, f: OutstandingFilters): Promise<OutstandingTotals> {
  const term = f.q ? safe(f.q) : "";
  const { data, error } = await db
    .rpc("outstanding_totals", {
      p_q: term || undefined,
      p_project: f.project || undefined,
      p_from: f.from || undefined,
      p_to: f.to || undefined,
      p_state: f.state,
    })
    .single();
  if (error) throw error;
  return {
    bookings: Number(data?.bookings ?? 0),
    outstanding: Number(data?.outstanding ?? 0),
    overdueBookings: Number(data?.overdue_bookings ?? 0),
    overdueAmount: Number(data?.overdue_amount ?? 0),
    priceNotSet: Number(data?.price_not_set ?? 0),
    capped: false,
  };
}

/** One booking's money summary (booking detail). null when the caller cannot see it (accounts.view) or it is not an active booked booking. */
export async function bookingOutstanding(db: Db, bookingId: string): Promise<OutstandingRow | null> {
  const { data, error } = await db.from("booking_outstanding").select(COLS).eq("booking_id", bookingId).maybeSingle();
  if (error) throw error;
  return data ? toOutstandingDto(data as unknown as Row) : null;
}
