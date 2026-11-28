import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  COLLECT_STATUSES,
  type CollectFilters,
  type CollectRow,
  type CollectStatus,
  type CollectSummary,
} from "@/lib/payment-collect";
import type { Database } from "@/types/database.types";
import { fetchPageCounted } from "./fetch-all";
import { toOutstandingDto } from "./outstanding";

type Db = SupabaseClient<Database>;
export const COLLECT_PAGE_SIZE = 25;

const COLS =
  "booking_id, customer_id, customer_name, project_id, project_name, plot_no, payment_plan, total_price, total_paid, penalty_total, outstanding, next_due_date, is_overdue, overdue_amount, customer_phone, customer_email, collect_status";
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim();

type Row = Database["public"]["Views"]["booking_collect_list"]["Row"];
const toCollectRow = (r: Row): CollectRow => ({
  ...toOutstandingDto(r),
  status: (COLLECT_STATUSES as readonly string[]).includes(r.collect_status ?? "")
    ? (r.collect_status as CollectStatus)
    : "price_not_set",
  customerPhone: r.customer_phone,
  customerEmail: r.customer_email,
});

/**
 * Every booked booking the caller may see (accounts.view via the security_invoker views booking_outstanding / booking_collect_list) matching
 * project / customer-or-plot search. The status filter, the order and the page run IN SQL (migration 20270530120000); the KPI summary is the
 * SECURITY INVOKER aggregate collect_summary over the same project / search filters (not the status filter), so KPIs and list never disagree.
 */
export async function listCollections(
  db: Db,
  f: CollectFilters & { page: number; pageSize?: number },
): Promise<{ items: CollectRow[]; total: number; page: number; pageSize: number; summary: CollectSummary }> {
  const size = f.pageSize ?? COLLECT_PAGE_SIZE;
  const term = f.q ? safe(f.q) : "";
  const start = (f.page - 1) * size;
  const [page, sum] = await Promise.all([
    fetchPageCounted((from, to) => {
      let q = db.from("booking_collect_list").select(COLS, { count: "exact" });
      if (f.project) q = q.eq("project_id", f.project);
      if (term) q = q.or(`customer_name.ilike.*${term}*,plot_no.ilike.*${term}*`);
      if (f.status) q = q.eq("collect_status", f.status);
      return q
        .order("is_overdue", { ascending: false })
        .order("next_due_date", { ascending: true, nullsFirst: false })
        .order("booking_id")
        .range(from, to);
    }, start, size),
    db.rpc("collect_summary", { p_q: term || undefined, p_project: f.project || undefined }).single(),
  ]);
  if (sum.error) throw sum.error;
  const s = sum.data;
  const n = (v: number | string | null | undefined) => Number(v ?? 0);
  const billed = n(s?.billed);
  const byStatus: Record<CollectStatus, number> = {
    overdue: n(s?.n_overdue),
    unpaid: n(s?.n_unpaid),
    partial: n(s?.n_partial),
    paid: n(s?.n_paid),
    price_not_set: n(s?.n_price_not_set),
  };
  return {
    items: (page.rows as Row[]).map(toCollectRow),
    total: page.total,
    page: f.page,
    pageSize: size,
    summary: {
      bookings: n(s?.bookings),
      billed,
      collected: n(s?.collected),
      remaining: n(s?.remaining),
      overdue: n(s?.overdue),
      overdueBookings: byStatus.overdue,
      collectionPct: billed > 0 ? Math.round((n(s?.collected_priced) / billed) * 1000) / 10 : null,
      byStatus,
      capped: false,
    },
  };
}
