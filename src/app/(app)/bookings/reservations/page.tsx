import type { Metadata } from "next";
import { BookingTabs, BookingsView } from "@/components/features/bookings/bookings-view";
import { PageHeader } from "@/components/ui";
import { BOOKING_PANELS } from "@/lib/bookings";
import { can } from "@/lib/permissions";
import { bookingListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listBookings } from "@/server/services/bookings";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Reservations" };

export default async function ReservationsPage({
  searchParams,
}: PageProps<"/bookings/reservations">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  const raw = queryParams(await searchParams, ["project", "status", "from", "to", "page"]);
  const parsed = bookingListQuerySchema.safeParse(raw);
  const filters = {
    ...(parsed.success ? parsed.data : { page: 1 }),
    view: "reservations" as const,
  };
  const [result, projects] = await Promise.all([
    listBookings(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Reservations"
        description="Active and expired reservations. An expired reservation can be released back to Available inventory (FR-BKG-002)."
      />
      <BookingTabs active="reservations" />
      <BookingsView
        mode="reservations"
        bookings={result.bookings}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canAdd={can(session.access, "bookings", "add")}
        canEdit={can(session.access, "bookings", "edit")}
        basePath="/bookings/reservations"
      />
    </div>
  );
}
