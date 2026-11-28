import type { Metadata } from "next";
import { BookingTabs, BookingsView } from "@/components/features/bookings/bookings-view";
import { PageHeader } from "@/components/ui";
import { BOOKING_PANELS } from "@/lib/bookings";
import { can } from "@/lib/permissions";
import { bookingListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listBookings } from "@/server/services/bookings";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Bookings" };

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  const raw = queryParams(await searchParams, ["project", "status", "from", "to", "associate", "page"]);
  const parsed = bookingListQuerySchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listBookings(session.db, filters),
    // The project filter is a convenience: a viewer without plot access just gets no options.
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title={session.role.panel === "advisor" ? "My Bookings" : "Bookings"}
        description="Reservations and confirmed bookings (FR-BKG-006)."
      />
      <BookingTabs active="list" />
      <BookingsView
        mode="list"
        bookings={result.bookings}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canAdd={can(session.access, "bookings", "add")}
        canEdit={can(session.access, "bookings", "edit")}
        basePath="/bookings"
      />
    </div>
  );
}
