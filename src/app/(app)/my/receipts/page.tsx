import type { Metadata } from "next";
import { MyReceiptsView } from "@/components/features/portal/portal-views";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { MY_PANELS, portalPageSchema } from "@/lib/portal";
import { requirePageSession } from "@/server/auth/page-guard";
import { myCustomer, myReceipts } from "@/server/services/portal";
import { listReceipts } from "@/server/services/receipts";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "My Receipts" };

/** Customer: own money receipts (FR-CPT-004). Advisor: read-only receipts of the bookings he sold. Both download through a short-lived signed link. */
export default async function MyReceiptsPage({ searchParams }: PageProps<"/my/receipts">) {
  const session = await requirePageSession({ module: "accounts", panels: MY_PANELS });
  const parsed = portalPageSchema.safeParse(queryParams(await searchParams, ["page"]));
  const page = parsed.success ? parsed.data.page : 1;
  if (session.role.panel === "advisor") {
    const r = await listReceipts(session.db, { page });
    return (
      <div>
        <PageHeader
          title="My Receipts"
          description="Money receipts of the bookings you sold (read-only)."
        />
        <MyReceiptsView
          receipts={r.receipts}
          total={r.total}
          page={r.page}
          pageSize={r.pageSize}
          basePath="/my/receipts"
          downloadBase="/receipts"
        />
      </div>
    );
  }
  const me = await myCustomer(session.db, session.authUserId).catch(() => null);
  return (
    <div>
      <PageHeader title="My Receipts" description="Your money receipts. Download any of them as a PDF." />
      {me ? (
        <MyReceiptsView
          {...(await myReceipts(session.db, me.id, page))}
          basePath="/my/receipts"
          downloadBase="/me/receipts"
        />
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
