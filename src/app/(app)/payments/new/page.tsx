import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RecordPaymentForm } from "@/components/features/payments/record-payment-form";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ACCOUNTS_PANELS, todayIst } from "@/lib/payments";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  BOOKED_OPTION_LIMIT,
  bookedBookingOptions,
  listPaymentOptions,
} from "@/server/services/payments";
import { TruncationNote } from "@/components/ui/truncation-note";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Record payment" };

export default async function RecordPaymentPage({ searchParams }: PageProps<"/payments/new">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  if (!can(session.access, "accounts", "add")) redirect("/payments");
  const sp = queryParams(await searchParams, ["booking", "instalment"]);
  const [bookings, options] = await Promise.all([
    bookedBookingOptions(session.db).catch(() => []),
    listPaymentOptions(session.db),
  ]);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Payments", href: "/payments" }, { label: "Record payment" }]}
          />
        }
        title="Record payment"
        description="Enter a payment received for a confirmed booking."
      />
      <TruncationNote list={bookings} limit={BOOKED_OPTION_LIMIT} noun="most recent bookings" />
      <RecordPaymentForm
        bookings={bookings}
        types={options.types}
        modes={options.modes}
        initialBookingId={sp.booking}
        initialInstalmentId={sp.instalment}
        today={todayIst()}
      />
    </div>
  );
}
