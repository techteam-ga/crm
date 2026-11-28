import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GenerateReceiptView } from "@/components/features/receipts/generate-receipt-view";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { ACCOUNTS_PANELS } from "@/lib/payments";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { paymentsWithoutReceipt, RECEIPT_WORKLIST_LIMIT } from "@/server/services/payments";
import { TruncationNote } from "@/components/ui/truncation-note";

export const metadata: Metadata = { title: "Generate receipt" };

export default async function GenerateReceiptPage() {
  const session = await requirePageSession({ module: "accounts", panels: ACCOUNTS_PANELS });
  // Issuing a receipt is a write (rpc_issue_receipt needs accounts.add): viewers are sent back to the list.
  if (!can(session.access, "accounts", "add")) redirect("/receipts");
  const payments = await paymentsWithoutReceipt(session.db).catch(() => []);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb items={[{ label: "Receipts", href: "/receipts" }, { label: "Generate" }]} />
        }
        title="Generate receipt"
        description="Payments that do not have a receipt yet."
      />
      <TruncationNote
        list={payments}
        limit={RECEIPT_WORKLIST_LIMIT}
        noun="newest payments are checked"
        hint="Older payments without a receipt can be opened from the Payments list."
      />
      <GenerateReceiptView payments={payments} canRecord />
    </div>
  );
}
