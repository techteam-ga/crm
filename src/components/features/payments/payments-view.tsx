import { Eye, IndianRupee, Plus, Receipt } from "lucide-react";
import Link from "next/link";
import {
  Button,
  buttonVariants,
  Card,
  EmptyState,
  Field,
  FilterActions,
  FilterBar,
  Input,
  Pagination,
  Select,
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
import { formatDay, formatRupees } from "@/lib/format";
import type { PaymentView } from "@/lib/payments";

export type PaymentFilterValues = {
  q?: string;
  project?: string;
  mode?: string;
  type?: string;
  from?: string;
  to?: string;
  page: number;
};

/** Payments list (Table 14 P15 neighbourhood). Manual payments only; no totals beyond the record count (no price / balance exists yet). */
export function PaymentsView({
  payments,
  total,
  pageSize,
  filters,
  projects,
  modes = [],
  types = [],
  totalAmount,
  totalCapped = false,
  canAdd,
  basePath = "/payments",
}: {
  payments: PaymentView[];
  total: number;
  pageSize: number;
  filters: PaymentFilterValues;
  projects: { id: string; name: string }[];
  modes?: { id: string; label: string }[];
  types?: { id: string; label: string }[];
  /** Sum of ALL payments matching the filters (not just this page). */
  totalAmount?: number;
  totalCapped?: boolean;
  canAdd: boolean;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["q", "project", "mode", "type", "from", "to"] as const)
      if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(
    filters.q ||
    filters.project ||
    filters.mode ||
    filters.type ||
    filters.from ||
    filters.to
  );
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label={filtered ? "Payments matching filters" : "Payments recorded"}
          value={total}
          icon={<Receipt className="h-5 w-5" />}
        />
        {totalAmount !== undefined && (
          <StatCard
            label={filtered ? "Amount matching filters" : "Total amount collected"}
            value={formatRupees(totalAmount)}
            caption={totalCapped ? "First 5,000 payments" : undefined}
            icon={<IndianRupee className="h-5 w-5" />}
            testId="payments-total"
          />
        )}
      </div>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-52">
          <Field label="Customer" htmlFor="pf-q">
            <Input
              id="pf-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Customer name"
            />
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="pf-project">
            <Select id="pf-project" name="project" defaultValue={filters.project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-44">
          <Field label="Payment mode" htmlFor="pf-mode">
            <Select id="pf-mode" name="mode" defaultValue={filters.mode ?? ""}>
              <option value="">All modes</option>
              {modes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-44">
          <Field label="Payment type" htmlFor="pf-type">
            <Select id="pf-type" name="type" defaultValue={filters.type ?? ""}>
              <option value="">All types</option>
              {types.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Paid from" htmlFor="pf-from">
            <DateRangeInput id="pf-from" edge="from" pairId="pf-to" name="from" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Paid to" htmlFor="pf-to">
            <DateRangeInput id="pf-to" edge="to" pairId="pf-from" name="to" defaultValue={filters.to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canAdd && (
          <Link href="/payments/new" className={buttonVariants() + " sm:ml-auto"}>
            <Plus className="h-4 w-4" aria-hidden /> Record Payment
          </Link>
        )}
      </FilterBar>

      <Card className="p-0">
        {payments.length === 0 ? (
          <EmptyState
            title={filtered ? "No payments match these filters" : "No payments recorded yet"}
            description={
              filtered
                ? "Try different filters."
                : canAdd
                  ? "Record the first payment against a confirmed booking."
                  : "Payments you are allowed to see will appear here."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Payments</caption>
              <THead>
                <tr>
                  <Th>Date</Th>
                  <Th>Customer</Th>
                  <Th className="hidden lg:table-cell">Booking</Th>
                  <Th className="hidden xl:table-cell">Type · Mode</Th>
                  <Th className="hidden lg:table-cell">Receipt</Th>
                  <Th className="text-right">Amount</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {payments.map((p) => (
                  <Tr key={p.id}>
                    <Td label="Date" className="sm:whitespace-nowrap">
                      {formatDay(p.paymentDate)}
                    </Td>
                    <Td cardTitle>
                      <div className="[overflow-wrap:anywhere]">
                        {p.customerName ?? <span className="text-muted">Not visible</span>}
                      </div>
                      <div className="text-muted text-[12px] max-md:hidden lg:hidden">
                        {[p.projectName, p.plotNo && `Plot ${p.plotNo}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </Td>
                    <Td label="Booking" className="hidden lg:table-cell">
                      <Link
                        href={`/bookings/${p.bookingId}`}
                        className="text-primary hover:underline"
                      >
                        {[p.projectName, p.plotNo && `Plot ${p.plotNo}`]
                          .filter(Boolean)
                          .join(" · ") || "Booking"}
                      </Link>
                    </Td>
                    <Td label="Type · Mode" className="hidden xl:table-cell">
                      {[p.paymentTypeLabel, p.paymentModeLabel].filter(Boolean).join(" · ") || "—"}
                    </Td>
                    <Td label="Receipt" className="hidden lg:table-cell">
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
                    <Td
                      label="Amount"
                      className="text-right font-medium whitespace-nowrap tabular-nums"
                    >
                      {formatRupees(p.amount)}
                    </Td>
                    <Td className="text-right">
                      <Link
                        href={`/payments/${p.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only md:not-sr-only">View</span>
                        <span className="sr-only"> payment of {formatRupees(p.amount)}</span>
                      </Link>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      <Pagination
        className="mt-4"
        total={total}
        page={filters.page}
        pages={pages}
        pageSize={pageSize}
        noun="payment"
        href={link}
      />
    </>
  );
}
