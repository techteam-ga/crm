import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { NewBookingFlow } from "@/components/features/bookings/new-booking-flow";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { BOOKING_PANELS } from "@/lib/bookings";
import { can, scopeOf } from "@/lib/permissions";
import { pickProject } from "@/lib/plots";
import { requirePageSession } from "@/server/auth/page-guard";
import { listSellerOptions } from "@/server/services/associates";
import { availablePlots, getBooking } from "@/server/services/bookings";
import { listProjects } from "@/server/services/projects";
import { getPlot } from "@/server/services/plots";
import { LANDING_PATH } from "@/lib/constants";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "New booking" };

/** New Booking (P11): Plot → Customer → Rate / Discount / Payment plan → Confirm. `?reservation=` continues an existing reservation. */
export default async function NewBookingPage({ searchParams }: PageProps<"/bookings/new">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  if (!can(session.access, "bookings", "add")) redirect("/bookings");
  const sp = queryParams(await searchParams, ["project", "plot", "reservation", "associate"]);

  // Continue an existing, still-active reservation (Convert to Booking).
  if (sp.reservation && z.uuid().safeParse(sp.reservation).success) {
    const reservation = await getBooking(session.db, sp.reservation).catch(() => null);
    if (!reservation || reservation.displayStatus !== "reserved")
      redirect("/bookings/reservations");
    const plot = await getPlot(session.db, reservation.plotId).catch(() => null);
    return (
      <div>
        <PageHeader
          breadcrumbs={
            <Breadcrumb
              items={[{ label: "Bookings", href: "/bookings" }, { label: "New booking" }]}
            />
          }
          title="Convert to booking"
          description="Confirm the price and payment plan for this reservation."
        />
        <NewBookingFlow
          projects={[]}
          project={null}
          plots={[]}
          reservation={{
            booking: reservation,
            plotRate: plot?.plot.rate ?? null,
          }}
          canSearchCustomers={false}
        />
      </div>
    );
  }

  const projects = await listProjects(session.db).catch(() => []);
  if (projects.length === 0 && !can(session.access, "plots", "view")) redirect(LANDING_PATH);
  const project = pickProject(projects, sp.project);
  const plots = project ? await availablePlots(session.db, project.id) : [];
  // Staff with full booking scope pick the selling associate; an Advisor always sells as himself (decided by the database).
  const sellers =
    scopeOf(session.access, "bookings") === "all"
      ? await listSellerOptions(session.db).catch(() => [])
      : null;
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Bookings", href: "/bookings" }, { label: "New booking" }]}
          />
        }
        title="New booking"
        description="Select a plot and a customer, then confirm the price and payment plan."
      />
      <NewBookingFlow
        projects={projects.map((p) => ({ id: p.id, name: p.name, location: p.location }))}
        project={project ? { id: project.id, name: project.name } : null}
        plots={plots}
        initialPlotId={sp.plot}
        reservation={null}
        canSearchCustomers={can(session.access, "customers", "view")}
        sellers={sellers}
        initialSellerId={sp.associate}
      />
    </div>
  );
}
