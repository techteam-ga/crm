import type { Metadata } from "next";
import { MyBookingsView } from "@/components/features/portal/portal-views";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { CUSTOMER_PORTAL_PANELS } from "@/lib/portal";
import { requirePageSession } from "@/server/auth/page-guard";
import { myBookings, myCustomer } from "@/server/services/portal";

export const metadata: Metadata = { title: "My Bookings" };

export default async function MyBookingsPage() {
  const session = await requirePageSession({
    module: "bookings",
    panels: CUSTOMER_PORTAL_PANELS,
  });
  const me = await myCustomer(session.db, session.authUserId).catch(() => null);
  return (
    <div>
      <PageHeader title="My Bookings" description="Your plots and their payment status." />
      {me ? (
        <MyBookingsView bookings={await myBookings(session.db, me.id)} />
      ) : (
        <Card className="p-0">
          <EmptyState
            title="No customer profile linked"
            description="Your login is not linked to a customer record yet. Please contact the office."
          />
        </Card>
      )}
    </div>
  );
}
