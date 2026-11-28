import Link from "next/link";
import { Alert, buttonVariants, Card, CardHeader, DetailItem, StatusBadge } from "@/components/ui";
import { ReasonAction } from "@/components/features/shared/reason-action";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import type { PaymentView } from "@/lib/payments";
import { IssueReceiptButton, ReceiptDownloadButton } from "../receipts/receipt-actions";

/** One recorded payment. Read-only by design: financial history is append-only (corrections will be reversal entries). */
export function PaymentDetail({
  payment: p,
  canViewLedger,
  canIssueReceipt = false,
  canReverse = false,
  preview = false,
}: {
  payment: PaymentView;
  canViewLedger: boolean;
  /** Holds accounts.add: may issue the receipt of a payment recorded before receipts existed. */
  canIssueReceipt?: boolean;
  /** Holds the action payment.reverse (G8). The button is a convenience: the API and the database re-check it. */
  canReverse?: boolean;
  /** fixture screens: nothing is sent */
  preview?: boolean;
}) {
  const reversed = !!p.reversedAt;
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-muted text-[13px]">Amount received</div>
          <div className="text-kpi tabular-nums">{formatRupees(p.amount)}</div>
        </div>
        <StatusBadge tone={reversed ? "cancelled" : "paid"}>{reversed ? "Reversed" : "Recorded"}</StatusBadge>
      </Card>
      {reversed && (
        <Alert tone="warning">
          <strong>This payment was reversed</strong> on {formatDate(p.reversedAt!)}. A compensating
          debit was added to the customer ledger; the payment and its receipt are unchanged. Reason:{" "}
          {p.reversalReason ?? "(not visible with your access)"}
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Payment" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Payment date">{formatDay(p.paymentDate)}</DetailItem>
            <DetailItem label="Source">
              {p.source === "gateway" ? "Online payment (gateway)" : "Manual entry"}
            </DetailItem>
            <DetailItem label="Payment type">{p.paymentTypeLabel ?? "—"}</DetailItem>
            <DetailItem label="Payment mode">{p.paymentModeLabel ?? "—"}</DetailItem>
            <DetailItem label="UTR / Transaction reference">
              <span data-testid="payment-utr">{p.txnRef ?? "—"}</span>
            </DetailItem>
            {p.instalmentSeq !== null && (
              <DetailItem label="Applied to">EMI instalment No. {p.instalmentSeq}</DetailItem>
            )}
          </dl>
        </Card>
        <Card>
          <CardHeader title="Linked records" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Customer">
              {p.customerName ? (
                canViewLedger ? (
                  <Link
                    href={`/customers/${p.customerId}/ledger`}
                    className="text-primary font-medium hover:underline"
                  >
                    {p.customerName} · ledger
                  </Link>
                ) : (
                  p.customerName
                )
              ) : (
                <span className="text-muted">Not visible with your access</span>
              )}
            </DetailItem>
            <DetailItem label="Booking">
              <Link
                href={`/bookings/${p.bookingId}`}
                className="text-primary font-medium hover:underline"
              >
                {[p.projectName, p.plotNo && `Plot ${p.plotNo}`].filter(Boolean).join(" · ") ||
                  "Booking"}
              </Link>
            </DetailItem>
          </dl>
        </Card>
      </div>
      <Card>
        <CardHeader title="Receipt" />
        {p.receiptId ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-muted text-[12px]">Receipt no.</div>
              <Link
                href={`/receipts/${p.receiptId}`}
                className="text-primary text-[16px] font-semibold hover:underline"
              >
                {p.receiptNo}
              </Link>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <Link
                href={`/receipts/${p.receiptId}`}
                className={buttonVariants({ variant: "outline" })}
              >
                View receipt
              </Link>
              <ReceiptDownloadButton receiptId={p.receiptId} />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Alert tone="warning">
              <strong>No receipt yet.</strong> This payment was recorded before receipts were
              introduced.
              {canIssueReceipt
                ? " You can issue its receipt now."
                : " An authorised user can issue it."}
            </Alert>
            {canIssueReceipt && <IssueReceiptButton paymentId={p.id} />}
          </div>
        )}
      </Card>
      {canReverse && !reversed && p.source === "manual" && (
        <ReasonAction
          label="Reverse payment"
          title="Reverse this payment?"
          endpoint={`/payments/${p.id}/reverse`}
          confirmLabel="Reverse payment"
          testId="payment-reverse"
          previewDone={preview ? "Preview: the payment would be reversed." : undefined}
        >
          A reversal adds a compensating entry to the customer ledger. The payment and its receipt stay on
          record (marked reversed) and are never deleted or edited. A reversal cannot be undone.
        </ReasonAction>
      )}
      <Alert tone="info">
        This payment record cannot be edited or deleted. Mistakes are corrected by a reversal entry.
      </Alert>
    </div>
  );
}
