import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OpenCancellationForm } from "@/components/features/cancellations/open-cancellation-form";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { TruncationNote } from "@/components/ui/truncation-note";
import { BOOKING_PANELS } from "@/lib/bookings";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  CANCELLABLE_OPTION_LIMIT,
  cancellableBookingOptions,
  cancellationBookingContext,
} from "@/server/services/cancellations";
import { queryParams } from "../../query-params";
import { z } from "zod";

export const metadata: Metadata = { title: "Open cancellation" };

export default async function OpenCancellationPage({
  searchParams,
}: PageProps<"/cancellations/new">) {
  const session = await requirePageSession({ module: "bookings", panels: BOOKING_PANELS });
  // Super Admin ONLY (the API and the database enforce it again)
  if (!session.role.isSystem) redirect("/cancellations");
  const sp = queryParams(await searchParams, ["booking", "red"]);
  const bookingId = z.uuid().safeParse(sp.booking).success ? sp.booking : undefined;
  const [bookings, context] = await Promise.all([
    bookingId ? Promise.resolve([]) : cancellableBookingOptions(session.db),
    bookingId
      ? cancellationBookingContext(session.db, bookingId).catch(() => null)
      : Promise.resolve(null),
  ]);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[
              { label: "Cancellations", href: "/cancellations" },
              { label: "Open cancellation" },
            ]}
          />
        }
        title="Open cancellation"
        description="Capture the deductions; the refund is calculated from the posted payments. Nothing is cancelled until Cancel & Release."
      />
      <TruncationNote list={bookings} limit={CANCELLABLE_OPTION_LIMIT} noun="most recent bookings" />
      <OpenCancellationForm bookings={bookings} context={context} initialRedApprovalId={sp.red} />
    </div>
  );
}
