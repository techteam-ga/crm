import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmiColour, InstalmentStatus, InstalmentView } from "@/lib/emi";
import type { PaymentView } from "@/lib/payments";
import { todayIst } from "@/lib/payments";
import {
  pickNextDue,
  worstColour,
  type PayBookingOption,
  type PortalBooking,
  type PortalEmiBooking,
  type PortalSummary,
} from "@/lib/portal";
import { createGatewayOrderOwn } from "@/server/services/portal-pay";
import { AppError } from "@/server/http/errors";
import { toBookingDto } from "./bookings";
import { toPaymentDto } from "./payments";
import { toReceiptDto } from "./receipts";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const PORTAL_PAGE_SIZE = 25;
export { createGatewayOrderOwn };

/**
 * The signed-in customer's own record, derived ONLY from the login link (customers.user_id = the caller). Nothing the client sends can name another
 * customer. A login with no linked customer record (staff, advisor, investor, an unlinked customer login) gets 404: it has no portal data.
 */
export async function myCustomer(db: Db, authUserId: string): Promise<{ id: string; name: string }> {
  const { data, error } = await db
    .from("customers")
    .select("id, name")
    .eq("user_id", authUserId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "No customer profile is linked to this login.");
  return { id: data.id, name: data.name };
}

const BOOKING_COLS =
  "id, status, plot_id, customer_id, rate, discount, payment_plan, reserved_at, reserved_until, booked_at, released_at, cancelled_at, plots!inner(plot_no, status, project_id, projects(name)), customers(name), associate_id";

/** Own bookings (FR-CPT-001): every row is filtered by the derived customer AND by RLS. Never exposes the selling associate to the customer. */
export async function myBookings(db: Db, customerId: string): Promise<PortalBooking[]> {
  const { data, error } = await db
    .from("bookings")
    .select(BOOKING_COLS)
    .eq("customer_id", customerId)
    .order("reserved_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []).map((r) => ({
    ...toBookingDto({ ...r, associates: null } as unknown as Parameters<typeof toBookingDto>[0]),
    associateId: null,
    associateName: null,
    associateCode: null,
  }));
  const ids = rows.map((r) => r.id);
  const [tot, health, amounts] = ids.length
    ? await Promise.all([
        db
          .from("booking_payment_totals")
          .select("booking_id, payment_count, total_paid")
          .in("booking_id", ids),
        db
          .from("booking_emi_health")
          .select("booking_id, colour, missed_total")
          .eq("customer_id", customerId),
        db.from("booking_emi_amounts").select("booking_id, next_due_date").in("booking_id", ids),
      ])
    : [null, null, null];
  if (tot?.error) throw tot.error;
  if (health?.error) throw health.error;
  if (amounts?.error) throw amounts.error;
  const t = new Map((tot?.data ?? []).map((x) => [x.booking_id, x]));
  const h = new Map((health?.data ?? []).map((x) => [x.booking_id, x]));
  const a = new Map((amounts?.data ?? []).map((x) => [x.booking_id, x]));
  return rows.map((b) => {
    const hv = h.get(b.id);
    return {
      ...b,
      paymentCount: t.get(b.id)?.payment_count ?? 0,
      totalPaid: t.get(b.id)?.total_paid ?? 0,
      emi: hv
        ? {
            colour: (hv.colour as EmiColour | null) ?? null,
            missedTotal: hv.missed_total ?? 0,
            nextDueDate: a.get(b.id)?.next_due_date ?? null,
          }
        : null,
    };
  });
}

type BookingCtx = { projectName: string | null; plotNo: string | null };

/** Plot / project context for a set of the customer's own bookings (RLS + customer filter). */
async function bookingContext(db: Db, customerId: string): Promise<Map<string, BookingCtx>> {
  const { data, error } = await db
    .from("bookings")
    .select("id, plots(plot_no, projects(name))")
    .eq("customer_id", customerId);
  if (error) throw error;
  type R = { id: string; plots: { plot_no: string; projects: { name: string } | null } | null };
  return new Map(
    ((data ?? []) as unknown as R[]).map((b) => [
      b.id,
      { projectName: b.plots?.projects?.name ?? null, plotNo: b.plots?.plot_no ?? null },
    ]),
  );
}

type InstalmentRow = {
  id: string | null;
  booking_id: string | null;
  customer_id: string | null;
  seq: number | null;
  due_date: string | null;
  amount: number | null;
  paid_amount: number | null;
  remaining_amount: number | null;
  status: string | null;
  is_missed: boolean | null;
  paid_on_time: boolean | null;
  is_closed: boolean | null;
};
const INSTALMENT_COLS =
  "id, booking_id, customer_id, seq, due_date, amount, paid_amount, remaining_amount, status, is_missed, paid_on_time, is_closed";
const toInstalment = (r: InstalmentRow): InstalmentView => ({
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
});

/** Own EMI status, month by month with the derived colour (FR-CPT-002). Cancelled bookings keep their history, marked closed by the database. */
export async function myEmi(db: Db, customerId: string): Promise<PortalEmiBooking[]> {
  const [ins, health, amt, ctx] = await Promise.all([
    db
      .from("emi_instalment_state")
      .select(INSTALMENT_COLS)
      .eq("customer_id", customerId)
      .order("booking_id")
      .order("seq")
      .limit(5000),
    db
      .from("booking_emi_health")
      .select("booking_id, colour, missed_total")
      .eq("customer_id", customerId),
    db
      .from("booking_emi_amounts")
      .select(
        "booking_id, instalment_count, scheduled_total, paid_amount, unpaid_amount, overdue_amount, overdue_count, next_due_date, is_closed",
      ),
    bookingContext(db, customerId),
  ]);
  if (ins.error) throw ins.error;
  if (health.error) throw health.error;
  if (amt.error) throw amt.error;
  const byBooking = new Map<string, InstalmentView[]>();
  for (const r of (ins.data ?? []) as InstalmentRow[]) {
    const v = toInstalment(r);
    byBooking.set(v.bookingId, [...(byBooking.get(v.bookingId) ?? []), v]);
  }
  const h = new Map((health.data ?? []).map((x) => [x.booking_id, x]));
  const a = new Map((amt.data ?? []).map((x) => [x.booking_id, x]));
  return [...byBooking.entries()].map(([bookingId, instalments]) => {
    const hv = h.get(bookingId);
    const av = a.get(bookingId);
    return {
      bookingId,
      projectName: ctx.get(bookingId)?.projectName ?? null,
      plotNo: ctx.get(bookingId)?.plotNo ?? null,
      colour: (hv?.colour as EmiColour | null | undefined) ?? null,
      missedTotal: hv?.missed_total ?? 0,
      amounts: av
        ? {
            bookingId,
            instalmentCount: av.instalment_count ?? 0,
            scheduledTotal: av.scheduled_total ?? 0,
            paidAmount: av.paid_amount ?? 0,
            unpaidAmount: av.unpaid_amount ?? 0,
            overdueAmount: av.overdue_amount ?? 0,
            overdueCount: av.overdue_count ?? 0,
            nextDueDate: av.next_due_date ?? null,
            isClosed: !!av.is_closed,
          }
        : null,
      instalments,
    };
  });
}

const RECEIPT_COLS =
  "id, payment_id, booking_id, customer_id, amount, receipt_no, numbering_scheme, origin, issued_at, snapshot, receipt_documents(id)";

/** Own receipts (FR-CPT-004): newest first. The PDF is fetched per receipt through the signed-link route. */
export async function myReceipts(db: Db, customerId: string, page: number) {
  const start = (page - 1) * PORTAL_PAGE_SIZE;
  const { data, count, error } = await db
    .from("receipts")
    .select(RECEIPT_COLS, { count: "exact" })
    .eq("customer_id", customerId)
    .order("issued_at", { ascending: false })
    .order("id")
    .range(start, start + PORTAL_PAGE_SIZE - 1);
  if (error) throw error;
  return {
    receipts: ((data ?? []) as unknown as Parameters<typeof toReceiptDto>[0][]).map(toReceiptDto),
    total: count ?? 0,
    page,
    pageSize: PORTAL_PAGE_SIZE,
  };
}

/** Dashboard widgets for the customer (BRD 8.3): own plots, next EMI due, EMI colour, last receipt. */
export async function portalSummary(db: Db, me: { id: string; name: string }): Promise<PortalSummary> {
  const [bookings, emi, last] = await Promise.all([
    myBookings(db, me.id),
    myEmi(db, me.id),
    db
      .from("receipts")
      .select("id, receipt_no, amount, issued_at")
      .eq("customer_id", me.id)
      .order("issued_at", { ascending: false })
      .limit(1),
  ]);
  if (last.error) throw last.error;
  const active = bookings.filter((b) => b.status === "booked" || b.status === "reserved");
  const live = emi.filter((e) => !e.amounts?.isClosed);
  const { colour, needsRule } = worstColour(live.map((e) => e.colour));
  const nextDue = pickNextDue(
    live.flatMap((e) =>
      e.instalments.map((i) => ({ ...i, projectName: e.projectName, plotNo: e.plotNo })),
    ),
    todayIst(),
  );
  const r = last.data?.[0];
  return {
    customerName: me.name,
    bookingCount: bookings.length,
    plots: active.map((b) => ({ bookingId: b.id, projectName: b.projectName, plotNo: b.plotNo })),
    nextDue,
    colour,
    needsRule,
    hasEmi: live.length > 0,
    lastReceipt: r
      ? { id: r.id, receiptNo: r.receipt_no, amount: r.amount, issuedAt: r.issued_at }
      : null,
  };
}

/** Pay Now picker: the customer's own confirmed (booked) bookings with their unpaid instalments. Active payment types / modes come from the masters. */
export async function payChoices(
  db: Db,
  customerId: string,
): Promise<{
  bookings: PayBookingOption[];
  types: { id: string; label: string }[];
  modes: { id: string; label: string }[];
}> {
  const [bk, ins, masters] = await Promise.all([
    db
      .from("bookings")
      .select("id, plots!inner(plot_no, projects(name))")
      .eq("customer_id", customerId)
      .eq("status", "booked")
      .order("booked_at", { ascending: false })
      .limit(100),
    db
      .from("emi_instalment_state")
      .select("id, booking_id, seq, due_date, remaining_amount")
      .eq("customer_id", customerId)
      .gt("remaining_amount", 0)
      .eq("is_closed", false)
      .order("seq")
      .limit(2000),
    db
      .from("master_items")
      .select("id, label, master_type, sort_order")
      .eq("is_active", true)
      .in("master_type", ["payment_type", "payment_mode"])
      .order("sort_order")
      .order("label"),
  ]);
  if (bk.error) throw bk.error;
  if (ins.error) throw ins.error;
  if (masters.error) throw masters.error;
  type B = { id: string; plots: { plot_no: string; projects: { name: string } | null } | null };
  const pick = (t: string) =>
    (masters.data ?? [])
      .filter((m) => m.master_type === t)
      .map((m) => ({ id: m.id, label: m.label }));
  return {
    bookings: ((bk.data ?? []) as unknown as B[]).map((b) => ({
      id: b.id,
      label: `${b.plots?.projects?.name ? `${b.plots.projects.name} · ` : ""}Plot ${b.plots?.plot_no ?? "—"}`,
      instalments: (ins.data ?? [])
        .filter((i) => i.booking_id === b.id)
        .map((i) => ({
          id: i.id ?? "",
          seq: i.seq ?? 0,
          dueDate: i.due_date ?? "",
          remainingAmount: i.remaining_amount ?? 0,
        })),
    })),
    types: pick("payment_type"),
    modes: pick("payment_mode"),
  };
}

// ---- Advisor own-scope finance (G13): read-only, RLS decides which bookings (bookings I sold; downline with scope self_downline) --------------
const ADVISOR_PAYMENT_COLS =
  "id, booking_id, customer_id, amount, txn_ref, payment_date, source, created_at, payment_type:master_items!payments_payment_type_id_fkey(label), payment_mode:master_items!payments_payment_mode_id_fkey(label), receipt:receipts(id, receipt_no), allocation:emi_allocations(emi_instalments(seq)), bookings!inner(customers(name), plots!inner(plot_no, project_id, projects(name)))";

/**
 * My Payments (advisor): payments of bookings the caller sold. The customer embed is a LEFT join on purpose: a customer introduced by another advisor
 * is not visible to this advisor, but the payment on HIS booking still is (the name then shows as unavailable).
 */
export async function advisorPayments(
  db: Db,
  f: { q?: string; from?: string; to?: string; page: number },
) {
  let q = db.from("payments").select(ADVISOR_PAYMENT_COLS, { count: "exact" });
  if (f.from) q = q.gte("payment_date", f.from);
  if (f.to) q = q.lte("payment_date", f.to);
  const term = (f.q ?? "").replace(/[^A-Za-z0-9._ -]/g, "").trim();
  if (term) q = q.ilike("txn_ref", `%${term}%`);
  const start = (f.page - 1) * PORTAL_PAGE_SIZE;
  const { data, count, error } = await q
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(start, start + PORTAL_PAGE_SIZE - 1);
  if (error) throw error;
  return {
    payments: ((data ?? []) as unknown as Parameters<typeof toPaymentDto>[0][]).map(
      toPaymentDto,
    ) as PaymentView[],
    total: count ?? 0,
    page: f.page,
    pageSize: PORTAL_PAGE_SIZE,
  };
}
