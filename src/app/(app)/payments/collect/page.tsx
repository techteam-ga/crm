import type { Metadata } from "next";
import { PaymentCollectView } from "@/components/features/payments/payment-collect-view";
import { PaymentsTabs } from "@/components/features/payments/payments-tabs";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { paymentCollectQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listCollections } from "@/server/services/payment-collect";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Payment Collect" };

/** Payments › Payment Collect: how much is billed, collected and still remaining per booking, with share-to-pay links. */
export default async function PaymentCollectPage({
  searchParams,
}: PageProps<"/payments/collect">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  const parsed = paymentCollectQuerySchema.safeParse(
    queryParams(await searchParams, ["q", "project", "status", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects] = await Promise.all([
    listCollections(session.db, filters),
    listProjects(session.db).catch(() => []),
  ]);
  return (
    <div>
      <PageHeader
        title="Payments"
        description="Collections per booking: billed, collected, remaining and overdue. Share a payment link with the customer in one tap."
      />
      <PaymentsTabs active="collect" />
      <PaymentCollectView
        items={result.items}
        total={result.total}
        pageSize={result.pageSize}
        summary={result.summary}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canRecord={can(session.access, "accounts", "add")}
      />
    </div>
  );
}
