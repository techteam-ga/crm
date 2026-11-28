import { Plus } from "lucide-react";
import Link from "next/link";
import {
  buttonVariants,
  Card,
  CardHeader,
  EmptyState,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { formatDay, formatRupees } from "@/lib/format";
import type { BookingPaymentSummary, PaymentView } from "@/lib/payments";

/** "Payments" section of a booking: recorded payments and the sum PAID SO FAR (a fact, not a balance — no price exists, CD-2). */
export function BookingPayments({
  bookingId,
  payments,
  summary,
  canRecord,
}: {
  bookingId: string;
  payments: PaymentView[];
  summary: BookingPaymentSummary;
  canRecord: boolean;
}) {
  return (
    <Card>
      <CardHeader
        title="Payments"
        description={
          summary.paymentCount > 0
            ? `${summary.paymentCount} recorded · ${formatRupees(summary.totalPaid)} received so far`
            : "No payments recorded yet"
        }
        action={
          canRecord && (
            <Link
              href={`/payments/new?booking=${bookingId}`}
              className={buttonVariants({ size: "sm" })}
            >
              <Plus className="h-4 w-4" aria-hidden /> Record Payment
            </Link>
          )
        }
      />
      {payments.length === 0 ? (
        <EmptyState
          title="No payments yet"
          description={canRecord ? "Record the first payment for this booking." : undefined}
        />
      ) : (
        <TableContainer>
          <Table cards>
            <caption className="sr-only">Payments for this booking</caption>
            <THead>
              <tr>
                <Th>Date</Th>
                <Th className="hidden sm:table-cell">Type · Mode</Th>
                <Th className="hidden md:table-cell">Receipt</Th>
                <Th className="text-right">Amount</Th>
              </tr>
            </THead>
            <TBody>
              {payments.map((p) => (
                <Tr key={p.id}>
                  <Td className="whitespace-nowrap">
                    <Link
                      href={`/payments/${p.id}`}
                      className="text-primary font-medium hover:underline"
                    >
                      {formatDay(p.paymentDate)}
                    </Link>
                  </Td>
                  <Td label="Type · Mode" className="hidden sm:table-cell">
                    {[p.paymentTypeLabel, p.paymentModeLabel].filter(Boolean).join(" · ") || "—"}
                  </Td>
                  <Td label="Receipt" className="hidden md:table-cell">
                    {p.receiptId ? (
                      <Link
                        href={`/receipts/${p.receiptId}`}
                        className="text-primary hover:underline"
                      >
                        {p.receiptNo}
                      </Link>
                    ) : (
                      <span className="text-muted">None</span>
                    )}
                  </Td>
                  <Td label="Amount" className="text-right whitespace-nowrap tabular-nums">
                    {formatRupees(p.amount)}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
}
