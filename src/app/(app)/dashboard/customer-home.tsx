import { CustomerDashboard } from "@/components/features/portal/portal-views";
import { Card, EmptyState } from "@/components/ui";
import { can } from "@/lib/permissions";
import type { Session } from "@/server/auth/session";
import { myCustomer, portalSummary } from "@/server/services/portal";

/** Customer landing (BRD 8.3): own plot(s), next EMI due, EMI colour, last receipt, Pay Now. A login with no linked customer record sees an honest empty state. */
export async function CustomerPortalHome({ session }: { session: Session }) {
  const me = await myCustomer(session.db, session.authUserId).catch(() => null);
  if (!me)
    return (
      <Card className="p-0">
        <EmptyState
          title="No customer profile linked"
          description="Your login is not linked to a customer record yet. Please contact the office."
        />
      </Card>
    );
  const summary = await portalSummary(session.db, me).catch(() => null);
  if (!summary)
    return (
      <Card className="p-0">
        <EmptyState title="Your summary is not available" description="Please try again shortly." />
      </Card>
    );
  return (
    <CustomerDashboard summary={summary} canPay={can(session.access, "online_payments", "add")} />
  );
}
