import { AlertTriangle, Eye, Hourglass } from "lucide-react";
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
  StatusBadge,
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
import type { OutstandingFilters, OutstandingRow, OutstandingTotals } from "@/lib/outstanding";

export type OutstandingFilterValues = OutstandingFilters & { page: number };

/**
 * Outstanding & Overdue (FR-ACC-008, BRD P16): per booked booking, the derived total price, paid (net of reversals), penalties and outstanding, with the next due date.
 * Filters: project, customer, next-due range, state. Totals cover EVERY matching booking, not just the page. The price basis is a PLACEHOLDER (CD-2): a booking
 * whose price cannot be derived shows "Price not set" and is not counted in the outstanding total.
 */
export function OutstandingView({
  items,
  total,
  pageSize,
  filters,
  totals,
  projects,
  basePath = "/outstanding",
}: {
  items: OutstandingRow[];
  total: number;
  pageSize: number;
  filters: OutstandingFilterValues;
  totals: OutstandingTotals;
  projects: { id: string; label: string }[];
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["project", "q", "from", "to", "state"] as const)
      if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(filters.project || filters.q || filters.from || filters.to || filters.state);
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        <StatCard
          label="Total outstanding"
          value={<span data-testid="outstanding-total">{formatRupees(totals.outstanding)}</span>}
          icon={<Hourglass className="h-5 w-5" />}
        />
        <StatCard
          label="Overdue amount"
          value={<span data-testid="overdue-amount">{formatRupees(totals.overdueAmount)}</span>}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="alert"
        />
        <StatCard
          label="Overdue bookings"
          value={<span data-testid="overdue-count">{totals.overdueBookings}</span>}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="alert"
        />
        <StatCard
          label={filtered ? "Bookings matching filters" : "Bookings listed"}
          value={<span data-testid="outstanding-count">{totals.bookings}</span>}
          icon={<Hourglass className="h-5 w-5" />}
          tone="info"
        />
      </div>
      <p className="text-muted mb-4 text-[13px]">
        The price basis is a placeholder (client to confirm): area × rate − discount.
        {totals.priceNotSet > 0 &&
          ` ${totals.priceNotSet} booking(s) have no price and are not counted.`}
      </p>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-56">
          <Field label="Project" htmlFor="of-project">
            <Select id="of-project" name="project" defaultValue={filters.project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-52">
          <Field label="Customer" htmlFor="of-q">
            <Input
              id="of-q"
              name="q"
              type="search"
              placeholder="Customer name"
              defaultValue={filters.q}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Next due from" htmlFor="of-from">
            <DateRangeInput id="of-from" edge="from" pairId="of-to" name="from" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Next due to" htmlFor="of-to">
            <DateRangeInput id="of-to" edge="to" pairId="of-from" name="to" defaultValue={filters.to} />
          </Field>
        </div>
        <div className="w-full sm:w-44">
          <Field label="Show" htmlFor="of-state">
            <Select id="of-state" name="state" defaultValue={filters.state ?? ""}>
              <option value="">Still owing</option>
              <option value="overdue">Only overdue</option>
              <option value="all">All booked bookings</option>
            </Select>
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
      </FilterBar>
      <Card className="p-0">
        {items.length === 0 ? (
          <EmptyState
            title={filtered ? "No bookings match these filters" : "Nothing outstanding"}
            description={
              filtered
                ? "Try different filters."
                : "Every confirmed booking is fully paid, or has no derivable price yet."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Outstanding and overdue bookings</caption>
              <THead>
                <tr>
                  <Th>Customer</Th>
                  <Th className="hidden md:table-cell">Project · plot</Th>
                  <Th className="hidden lg:table-cell">Plan</Th>
                  <Th className="hidden sm:table-cell">Next due</Th>
                  <Th className="text-right">Price</Th>
                  <Th className="text-right">Paid</Th>
                  <Th className="text-right">Outstanding</Th>
                  <Th className="text-right">Overdue</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {items.map((r) => (
                  <Tr key={r.bookingId} data-overdue={r.isOverdue ? "true" : "false"}>
                    <Td className="font-medium [overflow-wrap:anywhere]">
                      {r.customerName ?? <span className="text-muted">Not visible</span>}
                      <div className="text-muted text-[12px] max-md:hidden md:hidden">
                        {[r.projectName, r.plotNo && `Plot ${r.plotNo}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </Td>
                    <Td label="Project · plot" className="hidden md:table-cell">
                      {[r.projectName, r.plotNo && `Plot ${r.plotNo}`]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </Td>
                    <Td label="Plan" className="hidden lg:table-cell">
                      {r.paymentPlan === "emi" ? "EMI" : r.paymentPlan === "full" ? "Full" : "—"}
                    </Td>
                    <Td label="Next due" className="hidden whitespace-nowrap sm:table-cell">
                      {r.nextDueDate ? formatDay(r.nextDueDate) : "—"}
                      {r.isOverdue && (
                        <div>
                          <StatusBadge tone="overdue">Overdue</StatusBadge>
                        </div>
                      )}
                    </Td>
                    <Td label="Price" className="text-right whitespace-nowrap tabular-nums">
                      {r.totalPrice === null ? (
                        <span className="text-muted">Price not set</span>
                      ) : (
                        formatRupees(r.totalPrice)
                      )}
                    </Td>
                    <Td label="Paid" className="text-right whitespace-nowrap tabular-nums">
                      {formatRupees(r.totalPaid)}
                    </Td>
                    <Td
                      label="Outstanding"
                      className="text-right font-medium whitespace-nowrap tabular-nums"
                    >
                      {r.outstanding === null ? (
                        <span className="text-muted">Price not set</span>
                      ) : (
                        formatRupees(r.outstanding)
                      )}
                    </Td>
                    <Td label="Overdue" className="text-right whitespace-nowrap tabular-nums">
                      {r.overdueAmount > 0 ? formatRupees(r.overdueAmount) : "—"}
                    </Td>
                    <Td className="text-right whitespace-nowrap">
                      <Link
                        href={`/bookings/${r.bookingId}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only md:not-sr-only">View</span>
                        <span className="sr-only"> of {r.customerName ?? "customer"}</span>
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
        noun="booking"
        href={link}
      />
    </>
  );
}
