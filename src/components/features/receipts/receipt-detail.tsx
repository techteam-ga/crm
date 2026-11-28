import Link from "next/link";
import { Alert, Badge, Card, CardHeader, DetailItem, StatusBadge } from "@/components/ui";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import { isPlaceholderScheme, type ReceiptView } from "@/lib/receipts";
import { ReceiptDownloadButton } from "./receipt-actions";

/** One receipt: the immutable snapshot (SRS Fig. 6 fields). No tax / GST / balance fields exist. */
export function ReceiptDetail({ receipt: r }: { receipt: ReceiptView }) {
  const s = r.snapshot;
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-muted text-[13px]">Receipt no.</div>
          <div className="text-kpi text-primary">{r.receiptNo}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <StatusBadge tone="paid">Issued {formatDate(r.issuedAt)}</StatusBadge>
            {r.reversed && <StatusBadge tone="cancelled">REVERSED</StatusBadge>}
            {r.origin === "backfill" && (
              <Badge tone="partial">Issued after the payment was recorded</Badge>
            )}
          </div>
        </div>
        <ReceiptDownloadButton receiptId={r.id} />
      </Card>

      {isPlaceholderScheme(r.numberingScheme) && (
        <Alert tone="warning">
          <strong>DEV placeholder receipt number.</strong> The final receipt numbering format is
          awaiting client confirmation. Numbers issued now keep this format permanently.
        </Alert>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Receipt"
            description="Details as recorded when the receipt was issued"
          />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Amount">{formatRupees(r.amount)}</DetailItem>
            <DetailItem label="Payment date">{formatDay(s.payment_date)}</DetailItem>
            <DetailItem label="Payment type">{s.payment_type ?? "—"}</DetailItem>
            <DetailItem label="Payment mode">{s.payment_mode ?? "—"}</DetailItem>
            <DetailItem label="UTR / Transaction reference">{s.txn_ref ?? "—"}</DetailItem>
            <DetailItem label="Collected by">{s.collected_by ?? "—"}</DetailItem>
          </dl>
        </Card>
        <Card>
          <CardHeader title="Linked records" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Project">{s.project ?? "—"}</DetailItem>
            <DetailItem label="Plot No.">{s.plot_no ?? "—"}</DetailItem>
            <DetailItem label="Customer">{s.customer ?? "—"}</DetailItem>
            <DetailItem label="Associate">{s.associate ?? "—"}</DetailItem>
            <DetailItem label="Payment">
              <Link
                href={`/payments/${r.paymentId}`}
                className="text-primary font-medium hover:underline"
              >
                View payment
              </Link>
            </DetailItem>
            <DetailItem label="Booking">
              <Link
                href={`/bookings/${r.bookingId}`}
                className="text-primary font-medium hover:underline"
              >
                View booking
              </Link>
            </DetailItem>
          </dl>
        </Card>
      </div>
      <Alert tone="info">
        A receipt cannot be edited or deleted. The associate is recorded once the associate module
        exists. The PDF is generated from this record, so it never changes.
      </Alert>
    </div>
  );
}
