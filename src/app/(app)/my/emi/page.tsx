import type { Metadata } from "next";
import { AdvisorEmiView, MyEmiView } from "@/components/features/portal/portal-views";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { MY_PANELS, portalPageSchema } from "@/lib/portal";
import { requirePageSession } from "@/server/auth/page-guard";
import { listEmi } from "@/server/services/emi";
import { myCustomer, myEmi } from "@/server/services/portal";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "My EMI Status" };

/** Customer: own plan month by month (FR-CPT-002). Advisor: read-only EMI health of the bookings he sold (scope own / self_downline). */
export default async function MyEmiPage({ searchParams }: PageProps<"/my/emi">) {
  const session = await requirePageSession({ module: "emi", panels: MY_PANELS });
  if (session.role.panel === "advisor") {
    const parsed = portalPageSchema.safeParse(queryParams(await searchParams, ["page"]));
    const r = await listEmi(session.db, { page: parsed.success ? parsed.data.page : 1 });
    return (
      <div>
        <PageHeader
          title="My EMI"
          description="EMI plans of the bookings you sold (read-only). Colours are derived from due dates and payments."
        />
        <AdvisorEmiView items={r.items} total={r.total} page={r.page} pageSize={r.pageSize} />
      </div>
    );
  }
  const me = await myCustomer(session.db, session.authUserId).catch(() => null);
  return (
    <div>
      <PageHeader
        title="My EMI Status"
        description="Your EMI plan month by month, with the payment status for each month."
      />
      {me ? (
        <MyEmiView plans={await myEmi(session.db, me.id)} />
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
