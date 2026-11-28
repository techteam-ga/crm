import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ReceiptDetail } from "@/components/features/receipts/receipt-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getReceipt } from "@/server/services/receipts";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: PageProps<"/receipts/[id]">) {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const receipt = await getReceipt(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Receipts", href: "/receipts" }, { label: receipt.receiptNo }]}
          />
        }
        title="Money receipt"
        description={
          receipt.snapshot.customer ? `Issued for ${receipt.snapshot.customer}` : "Receipt details"
        }
      />
      <ReceiptDetail receipt={receipt} />
    </div>
  );
}
