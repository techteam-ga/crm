import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OnlinePaymentDetail } from "@/components/features/gateway/online-payment-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { hasAction } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getGatewayTransaction, getReconciliation } from "@/server/services/gateway";

export const metadata: Metadata = { title: "Online payment" };

export default async function OnlinePaymentPage({ params }: PageProps<"/online-payments/[id]">) {
  const session = await requirePageSession({ module: "online_payments", panels: ACCOUNTS_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const t = await getGatewayTransaction(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const reconciliation = await getReconciliation(session.db, id).catch(() => null);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[
              { label: "Online Payments", href: "/online-payments" },
              { label: "Online payment" },
            ]}
          />
        }
        title="Online payment"
        description="Gateway transaction"
      />
      <OnlinePaymentDetail
        t={t}
        canRecheck={hasAction(session.access, "payment.reconcile")}
        reconciliation={reconciliation}
      />
    </div>
  );
}
