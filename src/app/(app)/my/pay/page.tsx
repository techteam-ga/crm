import type { Metadata } from "next";
import { PayNowForm } from "@/components/features/portal/pay-now-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { CUSTOMER_PORTAL_PANELS } from "@/lib/portal";
import { requirePageSession } from "@/server/auth/page-guard";
import { myCustomer, payChoices } from "@/server/services/portal";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Pay Online" };

/** BRD 8.2 / 8.3 Customer "Pay Online" / Pay Now: own booking or EMI instalment only (scope own); test mode, FAKE gateway. */
export default async function PayOnlinePage({ searchParams }: PageProps<"/my/pay">) {
  const session = await requirePageSession({
    module: "online_payments",
    panels: CUSTOMER_PORTAL_PANELS,
  });
  const header = <PageHeader title="Pay Online" description="Pay an instalment or booking amount (test mode)." />;
  const me = await myCustomer(session.db, session.authUserId).catch(() => null);
  if (!me || !can(session.access, "online_payments", "add"))
    return (
      <div>
        {header}
        <Card className="p-0">
          <EmptyState
            title="Online payment is not available"
            description="Your login cannot make online payments. Please contact the office."
          />
        </Card>
      </div>
    );
  const sp = queryParams(await searchParams, ["booking", "instalment"]);
  const choices = await payChoices(session.db, me.id);
  return (
    <div>
      {header}
      <PayNowForm
        {...choices}
        initialBookingId={sp.booking}
        initialInstalmentId={sp.instalment}
      />
    </div>
  );
}
