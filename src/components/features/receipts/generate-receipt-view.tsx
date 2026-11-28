import Link from "next/link";
import {
  Alert,
  buttonVariants,
  Card,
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
import type { PaymentView } from "@/lib/payments";
import { IssueReceiptButton } from "./receipt-actions";

/**
 * Generate Receipt (BRD P20). A receipt is issued automatically with every payment, so the only payments that can still need one are those
 * recorded before receipts existed. Each gets its single canonical receipt on request (safe to click twice). No free-standing receipt exists.
 */
export function GenerateReceiptView({
  payments,
  canRecord,
}: {
  payments: PaymentView[];
  canRecord: boolean;
}) {
  return (
    <div className="space-y-4">
      <Alert tone="info">
        A money receipt is generated automatically whenever a payment is recorded. Payments that
        were recorded before receipts existed are listed here so their receipt can be generated.
      </Alert>
      <Card className="p-0">
        {payments.length === 0 ? (
          <EmptyState
            title="Every payment already has a receipt"
            description="Record a payment and its receipt is generated with it."
            action={
              canRecord ? (
                <Link href="/payments/new" className={buttonVariants()}>
                  Record Payment
                </Link>
              ) : undefined
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Payments without a receipt</caption>
              <THead>
                <tr>
                  <Th>Date</Th>
                  <Th>Customer</Th>
                  <Th className="hidden md:table-cell">Project · Plot</Th>
                  <Th className="text-right">Amount</Th>
                  <Th className="text-right">Receipt</Th>
                </tr>
              </THead>
              <TBody>
                {payments.map((p) => (
                  <Tr key={p.id}>
                    <Td label="Date" className="sm:whitespace-nowrap">
                      {formatDay(p.paymentDate)}
                    </Td>
                    <Td cardTitle>
                      {p.customerName ?? <span className="text-muted">Not visible</span>}
                    </Td>
                    <Td label="Project · Plot" className="hidden md:table-cell">
                      {[p.projectName, p.plotNo && `Plot ${p.plotNo}`]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </Td>
                    <Td label="Amount" className="text-right whitespace-nowrap tabular-nums">
                      {formatRupees(p.amount)}
                    </Td>
                    <Td className="text-right">
                      <IssueReceiptButton paymentId={p.id} />
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
    </div>
  );
}
