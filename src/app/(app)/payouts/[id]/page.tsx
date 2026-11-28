import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PayoutDetail } from "@/components/features/sales-team/payout-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { hasAction } from "@/lib/permissions";
import { SALES_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getPayout } from "@/server/services/commissions";

export const metadata: Metadata = { title: "Payout" };

export default async function PayoutPage({ params }: PageProps<"/payouts/[id]">) {
  const session = await requirePageSession({ module: "commission_payout", panels: SALES_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const payout = await getPayout(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        title={`Payout #${payout.payoutNo}`}
        description={payout.associateCode ? `${payout.associateName} · ${payout.associateCode}` : payout.associateName}
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Payouts", href: "/payouts" }, { label: `#${payout.payoutNo}` }]}
          />
        }
      />
      <PayoutDetail
        payout={payout}
        can={{
          verify: hasAction(session.access, "payout.verify"),
          approve: hasAction(session.access, "payout.approve"),
          pay: hasAction(session.access, "payout.pay"),
        }}
        viewerId={session.authUserId}
      />
    </div>
  );
}
