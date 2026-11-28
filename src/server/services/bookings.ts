import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  displayStatusOf,
  type BOOKING_FILTER_STATUSES,
  type BookingStatus,
  type BookingView,
  type PaymentPlan,
} from "@/lib/bookings";
import { AppError } from "@/server/http/errors";
import { fetchAll } from "./fetch-all";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const BOOKING_PAGE_SIZE = 25;

const COLS =
  "id, status, plot_id, customer_id, rate, discount, payment_plan, reserved_at, reserved_until, booked_at, released_at, cancelled_at, completed_at, plots!inner(plot_no, status, project_id, projects(name)), customers(name), associate_id, associates(full_name, associate_code)";

type Row = {
  id: string;
  status: string;
  plot_id: string;
  customer_id: string;
  rate: number | null;
  discount: number | null;
  payment_plan: string | null;
  reserved_at: string;
  reserved_until: string;
  booked_at: string | null;
  released_at: string | null;
  cancelled_at: string | null;
  completed_at: string | null;
  plots: {
    plot_no: string;
    status: string;
    project_id: string;
    projects: { name: string } | null;
  } | null;
  customers: { name: string } | null;
  associate_id: string | null;
  associates: { full_name: string; associate_code: string | null } | null;
};

export const toBookingDto = (r: Row, now = new Date()): BookingView => ({
  id: r.id,
  status: r.status as BookingStatus,
  displayStatus: displayStatusOf(r.status as BookingStatus, r.reserved_until, now),
  plotId: r.plot_id,
  plotNo: r.plots?.plot_no ?? "—",
  plotStatus: r.plots?.status ?? null,
  projectId: r.plots?.project_id ?? null,
  projectName: r.plots?.projects?.name ?? null,
  customerId: r.customer_id,
  customerName: r.customers?.name ?? null,
  associateId: r.associate_id,
  associateName: r.associates?.full_name ?? null,
  associateCode: r.associates?.associate_code ? String(r.associates.associate_code) : null,
  rate: r.rate,
  discount: r.discount,
  paymentPlan: r.payment_plan as PaymentPlan | null,
  reservedAt: r.reserved_at,
  reservedUntil: r.reserved_until,
  bookedAt: r.booked_at,
  releasedAt: r.released_at,
  cancelledAt: r.cancelled_at,
  completedAt: r.completed_at ?? null,
});

type Filters = {
  project?: string;
  status?: (typeof BOOKING_FILTER_STATUSES)[number];
  from?: string;
  to?: string;
  view?: "reservations";
  associate?: string;
  page: number;
};

/** Booking List (P13 / FR-BKG-006) and Reservations (P12). RLS decides which bookings the caller can see at all. */
export async function listBookings(db: Db, f: Filters, now = new Date()) {
  const nowIso = now.toISOString();
  let q = db.from("bookings").select(COLS, { count: "exact" });
  if (f.project) q = q.eq("plots.project_id", f.project);
  if (f.associate) q = q.eq("associate_id", f.associate);
  if (f.view === "reservations") q = q.eq("status", "reserved");
  if (f.status === "reserved") q = q.eq("status", "reserved").gt("reserved_until", nowIso);
  else if (f.status === "expired") q = q.eq("status", "reserved").lte("reserved_until", nowIso);
  else if (f.status) q = q.eq("status", f.status);
  // Dates are calendar days in India time (Asia/Kolkata).
  if (f.from) q = q.gte("reserved_at", `${f.from}T00:00:00+05:30`);
  if (f.to)
    q = q.lt(
      "reserved_at",
      new Date(Date.parse(`${f.to}T00:00:00+05:30`) + 86_400_000).toISOString(),
    );
  q =
    f.view === "reservations"
      ? q.order("reserved_until", { ascending: true }).order("id")
      : q.order("reserved_at", { ascending: false }).order("id");
  const start = (f.page - 1) * BOOKING_PAGE_SIZE;
  const { data, count, error } = await q.range(start, start + BOOKING_PAGE_SIZE - 1);
  if (error) throw error;
  return {
    bookings: ((data ?? []) as unknown as Row[]).map((r) => toBookingDto(r, now)),
    total: count ?? 0,
    page: f.page,
    pageSize: BOOKING_PAGE_SIZE,
  };
}

export async function getBooking(db: Db, id: string, now = new Date()): Promise<BookingView> {
  const { data, error } = await db.from("bookings").select(COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Booking not found.");
  return toBookingDto(data as unknown as Row, now);
}

/** Available plots of one project (the only plots that can be reserved). */
export async function availablePlots(db: Db, projectId: string) {
  const data = await fetchAll((from, to) =>
    db
      .from("plots")
      .select("id, plot_no, size, area, rate, facing, is_corner, premium")
      .eq("project_id", projectId)
      .eq("status", "available")
      .order("id")
      .range(from, to),
  );
  const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  return data
    .map((p) => ({
      id: p.id,
      plotNo: p.plot_no,
      size: p.size,
      area: p.area,
      rate: p.rate,
      facing: p.facing,
      isCorner: p.is_corner,
      premium: p.premium,
    }))
    .sort((a, b) => collator.compare(a.plotNo, b.plotNo));
}

/** The database functions are the authority (permission, scope, plot state, locking); these only call them. */
export async function reservePlot(
  db: Db,
  v: { plotId: string; customerId: string; associateId?: string | null },
) {
  const { data, error } = await db.rpc("rpc_reserve_plot", {
    p_plot_id: v.plotId,
    p_customer_id: v.customerId,
    p_associate_id: (v.associateId ?? null) as unknown as string,
  });
  if (error) throw error;
  return { id: data as string };
}

export async function confirmBooking(
  db: Db,
  id: string,
  v: { rate: number; discount: number; paymentPlan: PaymentPlan },
) {
  const { error } = await db.rpc("rpc_confirm_booking", {
    p_booking_id: id,
    p_rate: v.rate,
    p_discount: v.discount,
    p_plan: v.paymentPlan,
  });
  if (error) throw error;
  return { id };
}

export async function releaseReservation(db: Db, id: string) {
  const { error } = await db.rpc("rpc_release_reservation", { p_booking_id: id });
  if (error) throw error;
  return { id };
}

/** Staff change the SELLING associate of a live booking (reserved / booked). Null = company sale (no commission). */
export async function setBookingAssociate(db: Db, id: string, associateId: string | null) {
  const { data, error } = await db.rpc("rpc_set_booking_associate", {
    p_booking_id: id,
    p_associate_id: associateId as unknown as string,
  });
  if (error) throw error;
  return data as { id: string; changed: boolean };
}

/** Mark Registration Complete (P13): outstanding must be 0 (PLACEHOLDER setting); the plot becomes Sold. One database function, one transaction. */
export async function completeBooking(db: Db, id: string) {
  const { data, error } = await db.rpc("rpc_complete_booking", { p_booking_id: id });
  if (error) throw error;
  return data as { id: string; replayed: boolean };
}
