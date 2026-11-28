import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BookingDetail } from "@/components/features/bookings/booking-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { BOOKING_PANELS } from "@/lib/bookings";
import { can, scopeOf } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { listSellerOptions } from "@/server/services/associates";
import { getBooking } from "@/server/services/bookings";
import { getSchedule } from "@/server/services/emi";
import { bookingPayments } from "@/server/services/payments";
import { bookingOutstanding } from "@/server/services/outstanding";

export const metadata: Metadata = { title: "Booking" };

export default async function BookingPage({ params }: PageProps<"/bookings/[id]">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const booking = await getBooking(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  // Payments section only for roles that may view accounts (Table 9); a failure never hides the booking itself.
  const canViewAccounts = can(session.access, "accounts", "view") && session.role.panel === "admin";
  const payments = canViewAccounts ? await bookingPayments(session.db, id).catch(() => null) : null;
  const outstanding =
    canViewAccounts && booking.status === "booked"
      ? await bookingOutstanding(session.db, id).catch(() => null)
      : null;
  const canViewEmi = can(session.access, "emi", "view") && session.role.panel === "admin";
  const emi = canViewEmi ? await getSchedule(session.db, id).catch(() => null) : null;
  // Cancellation cases of this booking (RLS decides who sees them) and whether the Super Admin may open one.
  const cases = await session.db
    .from("cancellation_cases")
    .select("id, state")
    .eq("booking_id", id)
    .order("initiated_at", { ascending: false })
    .then(
      (r) => r.data ?? [],
      () => [],
    );
  const hasOpenCase = cases.some((c) =>
    ["awaiting_approval", "on_hold", "approved"].includes(c.state),
  );
  const canSetSeller =
    can(session.access, "bookings", "edit") && scopeOf(session.access, "bookings") === "all";
  const sellers = canSetSeller ? await listSellerOptions(session.db).catch(() => []) : null;
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Bookings", href: "/bookings" }, { label: `Plot ${booking.plotNo}` }]}
          />
        }
        title={`${booking.projectName ? `${booking.projectName} · ` : ""}Plot ${booking.plotNo}`}
        description="Booking details"
      />
      <BookingDetail
        booking={booking}
        canAdd={can(session.access, "bookings", "add")}
        canEdit={can(session.access, "bookings", "edit")}
        canViewCustomer={can(session.access, "customers", "view")}
        payments={payments}
        canRecordPayment={can(session.access, "accounts", "add") && booking.status === "booked"}
        emi={emi}
        canCreateEmiSchedule={
          can(session.access, "emi", "add") &&
          booking.status === "booked" &&
          booking.paymentPlan === "emi" &&
          !!emi &&
          emi.instalments.length === 0
        }
        canCancel={
          session.role.isSystem &&
          (booking.status === "reserved" || booking.status === "booked") &&
          !hasOpenCase
        }
        cancellationCases={cases}
        sellers={sellers}
        outstanding={outstanding}
        canComplete={
          can(session.access, "bookings", "edit") &&
          scopeOf(session.access, "bookings") === "all" &&
          booking.status === "booked" &&
          !hasOpenCase
        }
      />
    </div>
  );
}
