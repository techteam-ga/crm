import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CrmSummary, InventorySummary } from "@/lib/dashboard";
import { can, type Access } from "@/lib/permissions";
import { quickActions, type AdminDashboard, type AdvisorDashboard } from "@/lib/reports";
import type { Database } from "@/types/database.types";
import { careerProgress, ownAssociateId } from "./career";
import { myEarnings } from "./commissions";
import { fetchAll } from "./fetch-all";
import { paymentsFilteredTotal } from "./payments";
import { statusBoard } from "./projects";

type Db = SupabaseClient<Database>;

/** Read-only dashboard figures. Everything is counted through the caller's own RLS-scoped client — nothing is estimated. */
export async function inventorySummary(db: Db): Promise<InventorySummary> {
  const b = await statusBoard(db);
  return {
    projectCount: b.projects.length,
    totalPlots: b.totalPlots,
    totals: b.totals,
    projects: b.projects,
  };
}

export async function crmSummary(db: Db): Promise<CrmSummary> {
  const [{ count, error }, kyc, sources, recent] = await Promise.all([
    db.from("customers").select("id", { count: "exact", head: true }),
    db
      .from("customer_kyc_summary")
      .select("customer_id", { count: "exact", head: true })
      .gt("document_count", 0),
    db
      .from("master_items")
      .select("id, label")
      .eq("master_type", "customer_source")
      .order("sort_order")
      .order("label"),
    db
      .from("customers")
      .select("id, name, source_id, created_at")
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  if (error) throw error;
  if (kyc.error) throw kyc.error;
  if (sources.error) throw sources.error;
  if (recent.error) throw recent.error;
  const labels = new Map((sources.data ?? []).map((s) => [s.id, s.label]));
  const counts = await Promise.all(
    (sources.data ?? []).map(async (s) => {
      const r = await db
        .from("customers")
        .select("id", { count: "exact", head: true })
        .eq("source_id", s.id);
      if (r.error) throw r.error;
      return { label: s.label, count: r.count ?? 0 };
    }),
  );
  return {
    customerCount: count ?? 0,
    withDocuments: kyc.count ?? 0,
    bySource: counts,
    recent: (recent.data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      sourceLabel: r.source_id ? (labels.get(r.source_id) ?? "—") : "Associate referral",
      createdAt: r.created_at,
    })),
  };
}

const paise = (n: number | null | undefined) => Math.round(Number(n ?? 0) * 100);
const one = <T,>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

/**
 * Admin dashboard finance widgets (BRD 8.3, FR-RPT-004). Every figure is read through the caller's RLS-scoped client; a section the viewer may not
 * see is null (never zero-filled). Total Revenue is gross collections; Payment Collection is measured against the explicit EMI schedule (booking
 * price is client-blocked, CD-2), and the percentage is null when nothing is billed.
 */
export async function adminDashboard(db: Db, access: Access): Promise<AdminDashboard> {
  const seeAccounts = can(access, "accounts", "view");
  const seeBookings = can(access, "bookings", "view");
  const [finance, recent] = await Promise.all([
    seeAccounts
      ? (async () => {
          const [rev, refunds, emi] = await Promise.all([
            paymentsFilteredTotal(db, {}),
            fetchAll((a, b) =>
              db.from("refund_payments").select("id, amount").order("id").range(a, b),
            ),
            fetchAll((a, b) =>
              db
                .from("booking_emi_amounts")
                .select("booking_id, scheduled_total, paid_amount, unpaid_amount, overdue_amount")
                .order("booking_id")
                .range(a, b),
            ),
          ]);
          const sum = (
            k: "scheduled_total" | "paid_amount" | "unpaid_amount" | "overdue_amount",
          ) => emi.reduce((t, r) => t + paise(r[k]), 0) / 100;
          const billed = sum("scheduled_total");
          const received = sum("paid_amount");
          return {
            totalRevenue: rev.amount,
            refundsPaid: refunds.reduce((t, r) => t + paise(r.amount), 0) / 100,
            collection: {
              billed,
              received,
              pending: sum("unpaid_amount"),
              overdue: sum("overdue_amount"),
              percentReceived: billed > 0 ? Math.round((received / billed) * 1000) / 10 : null,
            },
          };
        })()
      : null,
    seeBookings
      ? (async () => {
          const { data, error } = await db
            .from("bookings")
            .select("id, status, created_at, customers(name), plots(plot_no, projects(name))")
            .order("created_at", { ascending: false })
            .limit(5);
          if (error) throw error;
          const ids = (data ?? []).map((b) => b.id);
          const paid = new Map<string, number>();
          const emi = new Map<string, { scheduled: number; unpaid: number }>();
          if (seeAccounts && ids.length) {
            const [p, e] = await Promise.all([
              db.from("booking_payment_totals").select("booking_id, total_paid").in("booking_id", ids),
              db
                .from("booking_emi_amounts")
                .select("booking_id, scheduled_total, unpaid_amount")
                .in("booking_id", ids),
            ]);
            for (const r of p.data ?? [])
              if (r.booking_id) paid.set(r.booking_id, Number(r.total_paid ?? 0));
            for (const r of e.data ?? [])
              if (r.booking_id)
                emi.set(r.booking_id, {
                  scheduled: Number(r.scheduled_total ?? 0),
                  unpaid: Number(r.unpaid_amount ?? 0),
                });
          }
          return (data ?? []).map((b) => {
            const plot = one(b.plots as never) as {
              plot_no: string;
              projects: { name: string } | { name: string }[] | null;
            } | null;
            const total = paid.get(b.id) ?? 0;
            const u = emi.get(b.id);
            const paymentStatus: "no_payment" | "partial" | "paid_up" =
              total <= 0
                ? "no_payment"
                : u && u.scheduled > 0 && u.unpaid <= 0
                  ? "paid_up"
                  : "partial";
            return {
              id: b.id,
              customerName: (one(b.customers as never) as { name: string } | null)?.name ?? null,
              projectName: one(plot?.projects)?.name ?? null,
              plotNo: plot?.plot_no ?? null,
              status: b.status,
              paidAmount: total,
              paymentStatus,
              createdAt: b.created_at,
            };
          });
        })()
      : null,
  ]);
  return { finance, recentBookings: recent, quickActions: quickActions(access) };
}

/** Property Advisor widgets (BRD 8.3, FR-RPT-005): My Customers, My Bookings, My Earnings, Target Progress, all in the caller's own scope. Null when the login is not linked to an associate. */
export async function advisorDashboard(
  db: Db,
  access: Access,
  authUserId: string,
): Promise<AdvisorDashboard | null> {
  const me = await ownAssociateId(db, authUserId).catch(() => null);
  if (!me) return null;
  const customerCount = () =>
    db
      .from("customers")
      .select("id", { count: "exact", head: true })
      .then(
        (r) => r.count ?? 0,
        () => 0,
      );
  const bookingCount = () =>
    db
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("status", "booked")
      .then(
        (r) => r.count ?? 0,
        () => 0,
      );
  const [customers, bookings, earnings, progress] = await Promise.all([
    can(access, "customers", "view") ? customerCount() : 0,
    can(access, "bookings", "view") ? bookingCount() : 0,
    can(access, "commission_payout", "view")
      ? myEarnings(db, me).then(
          (t) => t.total,
          () => 0,
        )
      : 0,
    can(access, "career", "view") ? careerProgress(db, me).catch(() => null) : null,
  ]);
  return {
    customers,
    bookings,
    earnings,
    targetPercent: progress?.percent ?? null,
    targetCaption: progress
      ? `${progress.sales} of ${progress.targetNeeded ?? "—"} sales this period`
      : "Not available",
  };
}
