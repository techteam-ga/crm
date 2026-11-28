import Link from "next/link";
import {
  Button,
  buttonVariants,
  Card,
  EmptyState,
  Field,
  FilterActions,
  FilterBar,
  Pagination,
  StatCard,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { DateRangeInput } from "@/components/ui/date-range-input";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import { LEDGER_ENTRY_LABEL, type LedgerRow, type LedgerTotals } from "@/lib/payments";
import { ArrowDownCircle, ArrowUpCircle } from "lucide-react";

/**
 * Customer ledger (FR-ACC-002, P21): debit / credit entries. Deliberately NO balance and NO outstanding amount: no charges are
 * posted yet (total price is an open client decision, CD-2) and which side a payment sits on is a placeholder (CD-19).
 */
export function LedgerView({
  entries,
  totals,
  customerId,
  filters = { page: 1 },
  total,
  pageSize = 100,
  basePath,
  withCustomerParam = false,
}: {
  entries: LedgerRow[];
  totals: LedgerTotals;
  /** Needed for the date filter / export / pagination links. */
  customerId?: string;
  filters?: { from?: string; to?: string; page: number };
  /** Number of entries matching the date range (all pages). */
  total?: number;
  pageSize?: number;
  basePath?: string;
  /** The page is the global ledger (/ledger?customer=...): filter, reset and pagination links keep the customer in the query. */
  withCustomerParam?: boolean;
}) {
  const ranged = !!(filters.from || filters.to);
  const count = total ?? entries.length;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    if (withCustomerParam && customerId) p.set("customer", customerId);
    if (filters.from) p.set("from", filters.from);
    if (filters.to) p.set("to", filters.to);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : (basePath ?? "");
  };
  return (
    <div className="space-y-4">
      {basePath && customerId && (
        <>
          <FilterBar method="get" action={basePath} className="mb-0">
            {withCustomerParam && <input type="hidden" name="customer" value={customerId} />}
            <div className="w-full sm:w-44">
              <Field label="Posted from" htmlFor="lf-from">
                <DateRangeInput id="lf-from" edge="from" pairId="lf-to" name="from" defaultValue={filters.from} />
              </Field>
            </div>
            <div className="w-full sm:w-44">
              <Field label="Posted to" htmlFor="lf-to">
                <DateRangeInput id="lf-to" edge="to" pairId="lf-from" name="to" defaultValue={filters.to} />
              </Field>
            </div>
            <FilterActions>
              <Button type="submit">Filter</Button>
              <a
                href={withCustomerParam ? `${basePath}?customer=${customerId}` : basePath}
                className={buttonVariants({ variant: "outline" })}
              >
                Reset
              </a>
            </FilterActions>
          </FilterBar>
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label={ranged ? "Debit in range" : "Total debit"}
          value={formatRupees(totals.totalDebit)}
          icon={<ArrowUpCircle className="h-5 w-5" />}
          tone="alert"
        />
        <StatCard
          label={ranged ? "Credit in range" : "Total credit"}
          value={formatRupees(totals.totalCredit)}
          icon={<ArrowDownCircle className="h-5 w-5" />}
        />
        <StatCard
          label={ranged ? "Entries in range" : "Entries"}
          value={totals.entryCount}
          icon={<ArrowDownCircle className="h-5 w-5" />}
          tone="info"
        />
      </div>
      <p className="text-muted text-[13px]">
        Balance convention is a placeholder (client to confirm): debits minus credits, so a negative
        balance means the customer has net-paid that amount.
      </p>
      <Card className="p-0">
        {entries.length === 0 ? (
          <EmptyState
            title={ranged ? "No ledger entries in this date range" : "No ledger entries yet"}
            description={
              ranged
                ? "Try a different date range."
                : "Entries appear when a payment is recorded for this customer."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Customer ledger</caption>
              <THead>
                <tr>
                  <Th>Posted</Th>
                  <Th>Entry</Th>
                  <Th className="hidden lg:table-cell">Booking</Th>
                  <Th className="text-right">Debit</Th>
                  <Th className="text-right">Credit</Th>
                  <Th className="text-right">Balance</Th>
                </tr>
              </THead>
              <TBody>
                {entries.map((e) => (
                  <Tr key={e.id}>
                    <Td label="Posted" wide className="whitespace-nowrap">
                      {formatDate(e.postedAt)}
                    </Td>
                    <Td cardTitle>
                      {e.paymentId ? (
                        <Link
                          href={`/payments/${e.paymentId}`}
                          className="text-primary font-medium hover:underline"
                        >
                          Payment{e.paymentDate ? ` · ${formatDay(e.paymentDate)}` : ""}
                        </Link>
                      ) : (
                        <span>{LEDGER_ENTRY_LABEL[e.entryType] ?? e.entryType}</span>
                      )}
                      <div className="text-muted text-[12px]">
                        {[e.paymentTypeLabel, e.paymentModeLabel, e.txnRef]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </Td>
                    <Td label="Booking" wide className="hidden lg:table-cell">
                      <Link
                        href={`/bookings/${e.bookingId}`}
                        className="text-primary hover:underline"
                      >
                        {[e.projectName, e.plotNo && `Plot ${e.plotNo}`]
                          .filter(Boolean)
                          .join(" · ") || "Booking"}
                      </Link>
                    </Td>
                    <Td label="Debit" className="text-right whitespace-nowrap tabular-nums">
                      {e.debit > 0 ? formatRupees(e.debit) : "—"}
                    </Td>
                    <Td label="Credit" className="text-right whitespace-nowrap tabular-nums">
                      {e.credit > 0 ? formatRupees(e.credit) : "—"}
                    </Td>
                    <Td
                      label="Balance"
                      className="text-right font-medium whitespace-nowrap tabular-nums"
                      data-testid="ledger-balance"
                    >
                      {e.runningBalance === null || e.runningBalance === undefined
                        ? "—"
                        : formatRupees(e.runningBalance)}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      {basePath && (
        <Pagination
          total={count}
          page={filters.page}
          pages={pages}
          pageSize={pageSize}
          noun="ledger row"
          href={link}
        />
      )}
    </div>
  );
}
