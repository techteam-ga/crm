import { Plus } from "lucide-react";
import Link from "next/link";
import {
  Alert,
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
import type { EmiAmountsView, EmiHealthView, InstalmentView } from "@/lib/emi";
import { EMI_COLOUR_MEANING } from "@/lib/emi";
import { EmiColourBadge, InstalmentStatusBadge } from "./emi-status";

/**
 * "EMI schedule" section of a booking: the explicit instalments, what has been paid against each, and the derived colour.
 * The amount strip is schedule-derived (3F-B). No total price, no outstanding balance, no interest, no penalty, no "next payment" advice (CD-2 / CD-9 unresolved).
 */
export function BookingEmi({
  bookingId,
  instalments,
  health,
  amounts = null,
  canCreate,
  canRecordPayment,
}: {
  bookingId: string;
  instalments: InstalmentView[];
  health: EmiHealthView | null;
  /** Schedule-derived amounts (3F-B). Not an outstanding balance (CD-2). */
  amounts?: EmiAmountsView | null;
  /** Holds emi.add and the booking is a confirmed EMI booking without a schedule. */
  canCreate: boolean;
  canRecordPayment: boolean;
}) {
  return (
    <Card>
      <CardHeader
        title="EMI schedule"
        description={
          instalments.length
            ? `${instalments.length} instalment${instalments.length === 1 ? "" : "s"} · entered explicitly`
            : "No schedule has been created for this booking"
        }
        action={
          <div className="flex items-center gap-2">
            {health && <EmiColourBadge colour={health.colour} />}
            {canCreate && (
              <Link
                href={`/emi/new?booking=${bookingId}`}
                className={buttonVariants({ size: "sm" })}
              >
                <Plus className="h-4 w-4" aria-hidden /> Create schedule
              </Link>
            )}
          </div>
        }
      />
      {health?.colour && (
        <p className="text-muted mb-3 text-[13px]">
          {EMI_COLOUR_MEANING[health.colour]} (as of today, derived from due dates and payments).
        </p>
      )}
      {health && !health.colour && (
        <Alert tone="warning" className="mb-3">
          Missed instalments are not consecutive, so no EMI colour is shown until a rule is
          confirmed.
        </Alert>
      )}
      {amounts?.isClosed && (
        <Alert tone="info" className="mb-3" data-testid="emi-closed-note">
          <strong>Booking cancelled.</strong> These instalments are kept as history. They are
          closed: no longer counted as overdue, and they no longer affect the EMI colour. Nothing
          was deleted or reversed.
        </Alert>
      )}
      {amounts && instalments.length > 0 && (
        <dl
          className="mb-4 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-5"
          aria-label="Schedule amounts"
        >
          {[
            ["Scheduled total", formatRupees(amounts.scheduledTotal), "scheduled"],
            ["Paid against schedule", formatRupees(amounts.paidAmount), "paid"],
            ["Unpaid (schedule)", formatRupees(amounts.unpaidAmount), "unpaid"],
            [
              "Overdue",
              `${formatRupees(amounts.overdueAmount)} (${amounts.overdueCount})`,
              "overdue",
            ],
            ["Next due", amounts.nextDueDate ? formatDay(amounts.nextDueDate) : "—", "next"],
          ].map(([label, value, key]) => (
            <div key={key} className="bg-page rounded-lg px-3 py-2">
              <dt className="text-muted">{label}</dt>
              <dd className="font-semibold tabular-nums" data-testid={`emi-amt-${key}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {instalments.length === 0 ? (
        <EmptyState
          title="No instalments"
          description={canCreate ? "Create a schedule by entering each instalment." : undefined}
        />
      ) : (
        <TableContainer>
          <Table cards>
            <caption className="sr-only">EMI instalments</caption>
            <THead>
              <tr>
                <Th>No.</Th>
                <Th>Due date</Th>
                <Th className="hidden text-right sm:table-cell">Amount</Th>
                <Th className="hidden text-right md:table-cell">Paid</Th>
                <Th className="hidden text-right md:table-cell">Remaining</Th>
                <Th>Status</Th>
                {canRecordPayment && (
                  <Th className="text-right">
                    <span className="sr-only">Payment</span>
                  </Th>
                )}
              </tr>
            </THead>
            <TBody>
              {instalments.map((i) => (
                <Tr key={i.id}>
                  <Td label="No." className="font-medium">
                    {i.seq}
                  </Td>
                  <Td label="Due date" className="whitespace-nowrap">
                    {formatDay(i.dueDate)}
                  </Td>
                  <Td
                    label="Amount"
                    className="hidden text-right whitespace-nowrap tabular-nums sm:table-cell"
                  >
                    {formatRupees(i.amount)}
                  </Td>
                  <Td
                    label="Paid"
                    className="hidden text-right whitespace-nowrap tabular-nums md:table-cell"
                  >
                    {formatRupees(i.paidAmount)}
                  </Td>
                  <Td
                    label="Remaining"
                    className="hidden text-right whitespace-nowrap tabular-nums md:table-cell"
                  >
                    {formatRupees(i.remainingAmount)}
                  </Td>
                  <Td label="Status">
                    <InstalmentStatusBadge status={i.status} />
                  </Td>
                  {canRecordPayment && (
                    <Td className="text-right">
                      {i.remainingAmount > 0 && !i.isClosed && (
                        <Link
                          href={`/payments/new?booking=${bookingId}&instalment=${i.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          Record<span className="sr-only"> payment for instalment {i.seq}</span>
                        </Link>
                      )}
                    </Td>
                  )}
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
}
