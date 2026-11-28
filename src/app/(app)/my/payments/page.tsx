import type { Metadata } from "next";
import { AdvisorPaymentsView } from "@/components/features/portal/portal-views";
import { PageHeader } from "@/components/ui";
import { ADVISOR_PANELS, portalPageSchema } from "@/lib/portal";
import { requirePageSession } from "@/server/auth/page-guard";
import { advisorPayments } from "@/server/services/portal";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "My Payments" };

/** BRD 8.2 Advisor "My Payments": READ-ONLY payments of the bookings the advisor sold (data scope own / self_downline decides, in the database). */
export default async function MyPaymentsPage({ searchParams }: PageProps<"/my/payments">) {
  const session = await requirePageSession({ module: "accounts", panels: ADVISOR_PANELS });
  const parsed = portalPageSchema.safeParse(queryParams(await searchParams, ["page"]));
  const r = await advisorPayments(session.db, { page: parsed.success ? parsed.data.page : 1 });
  return (
    <div>
      <PageHeader
        title="My Payments"
        description="Payments recorded against the bookings you sold (read-only)."
      />
      <AdvisorPaymentsView payments={r.payments} total={r.total} page={r.page} pageSize={r.pageSize} />
    </div>
  );
}
