import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ScheduleForm } from "@/components/features/emi/schedule-form";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { EMI_PANELS } from "@/lib/emi";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { SCHEDULE_OPTION_LIMIT, scheduleBookingOptions } from "@/server/services/emi";
import { TruncationNote } from "@/components/ui/truncation-note";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Create EMI schedule" };

export default async function NewSchedulePage({ searchParams }: PageProps<"/emi/new">) {
  const session = await requirePageSession({ module: "emi", panels: EMI_PANELS });
  if (!can(session.access, "emi", "add")) redirect("/emi");
  const sp = queryParams(await searchParams, ["booking"]);
  const bookings = await scheduleBookingOptions(session.db).catch(() => []);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "EMI tracking", href: "/emi" }, { label: "Create schedule" }]}
          />
        }
        title="Create EMI schedule"
        description="Enter the instalments for a confirmed EMI booking."
      />
      <TruncationNote list={bookings} limit={SCHEDULE_OPTION_LIMIT} noun="most recent EMI bookings" />
      <ScheduleForm bookings={bookings} initialBookingId={sp.booking} />
    </div>
  );
}
