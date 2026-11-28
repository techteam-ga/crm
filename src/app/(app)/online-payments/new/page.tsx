import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PayOnlineForm } from "@/components/features/gateway/pay-online-form";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { requirePageSession } from "@/server/auth/page-guard";
import { gatewayConfig } from "@/server/services/gateway";
import {
  BOOKED_OPTION_LIMIT,
  bookedBookingOptions,
  listPaymentOptions,
} from "@/server/services/payments";
import { TruncationNote } from "@/components/ui/truncation-note";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Pay online" };

export default async function PayOnlinePage({ searchParams }: PageProps<"/online-payments/new">) {
  const session = await requirePageSession({ module: "online_payments", panels: ACCOUNTS_PANELS });
  // temporary constraint: the same gate as a manual payment (who may start an online payment is an open decision)
  if (!can(session.access, "accounts", "add")) redirect("/online-payments");
  const config = await gatewayConfig(session.db);
  if (!config.enabled || !config.configured) redirect("/online-payments");
  const sp = queryParams(await searchParams, ["booking"]);
  const [bookings, options] = await Promise.all([
    bookedBookingOptions(session.db).catch(() => []),
    listPaymentOptions(session.db),
  ]);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[
              { label: "Online Payments", href: "/online-payments" },
              { label: "Pay online" },
            ]}
          />
        }
        title="Pay online"
        description="Start an online payment for a confirmed booking (test mode)."
      />
      <TruncationNote list={bookings} limit={BOOKED_OPTION_LIMIT} noun="most recent bookings" />
      <PayOnlineForm
        bookings={bookings}
        types={options.types}
        modes={options.modes}
        initialBookingId={sp.booking}
      />
    </div>
  );
}
