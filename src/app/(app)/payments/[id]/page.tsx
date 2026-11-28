import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PaymentDetail } from "@/components/features/payments/payment-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { can, hasAction } from "@/lib/permissions";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getPayment } from "@/server/services/payments";

export const metadata: Metadata = { title: "Payment" };

export default async function PaymentPage({ params }: PageProps<"/payments/[id]">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const payment = await getPayment(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb items={[{ label: "Payments", href: "/payments" }, { label: "Payment" }]} />
        }
        title="Payment"
        description="Recorded payment"
      />
      <PaymentDetail
        payment={payment}
        canViewLedger={can(session.access, "accounts", "view")}
        canIssueReceipt={can(session.access, "accounts", "add")}
        canReverse={hasAction(session.access, "payment.reverse")}
      />
    </div>
  );
}
