import { CalendarClock, Eye, HandCoins, Plus } from "lucide-react";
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
  LinkTabs,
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
import { EMI_COLOUR_LABEL, EMI_COLOURS, EMI_NEEDS_RULE_LABEL, type EmiListItem } from "@/lib/emi";
import { formatDay, formatRupees } from "@/lib/format";
import { EmiColourBadge } from "./emi-status";

export type EmiFilterValues = {
  colour?: string;
  project?: string;
  q?: string;
  dueFrom?: string;
  dueTo?: string;
  page: number;
};

export function EmiTabs({ active }: { active: "list" | "red" }) {
  return (
    <LinkTabs
      label="EMI sections"
      tabs={[
        { href: "/emi", label: "EMI Tracking", active: active === "list" },
        { href: "/emi/red-approvals", label: "Red Approvals", active: active === "red" },
      ]}
    />
  );
}

/**
 * EMI list (Table 14 P16): bookings that HAVE a schedule, with the colour the database derives from due dates and payments.
 * Amount columns are SCHEDULE-DERIVED facts (3F-B), not an outstanding balance (undefined, CD-2); no price, no penalty. Notifications are not sent (CD-20).
 * The due-date filter is an EMI operational filter (bookings with a not-fully-paid instalment due in the range), not the FR-ACC-008 Outstanding report.
 */
export function EmiView({
  items,
  total,
  pageSize,
  filters,
  projects,
  canAdd,
  canRecordPayment = false,
  basePath = "/emi",
}: {
  items: EmiListItem[];
  total: number;
  pageSize: number;
  filters: EmiFilterValues;
  projects: { id: string; name: string }[];
  canAdd: boolean;
  /** accounts.add: shows "Record Payment" on each open schedule (opens the payment form for that booking). */
  canRecordPayment?: boolean;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["colour", "project", "q", "dueFrom", "dueTo"] as const)
      if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(
    filters.colour ||
    filters.project ||
    filters.q ||
    filters.dueFrom ||
    filters.dueTo
  );
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label={filtered ? "Bookings matching filters" : "Bookings with an EMI schedule"}
          value={total}
          icon={<CalendarClock className="h-5 w-5" />}
        />
      </div>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-44">
          <Field label="EMI colour" htmlFor="ef-colour">
            <Select id="ef-colour" name="colour" defaultValue={filters.colour ?? ""}>
              <option value="">Any</option>
              {EMI_COLOURS.map((c) => (
                <option key={c} value={c}>
                  {EMI_COLOUR_LABEL[c]}
                </option>
              ))}
              <option value="review">{EMI_NEEDS_RULE_LABEL}</option>
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="ef-project">
            <Select id="ef-project" name="project" defaultValue={filters.project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-52">
          <Field label="Customer" htmlFor="ef-q">
            <Input
              id="ef-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Customer name"
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Unpaid due from" htmlFor="ef-from">
            <DateRangeInput id="ef-from" edge="from" pairId="ef-to" name="dueFrom" defaultValue={filters.dueFrom} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Unpaid due to" htmlFor="ef-to">
            <DateRangeInput id="ef-to" edge="to" pairId="ef-from" name="dueTo" defaultValue={filters.dueTo} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canAdd && (
          <Link href="/emi/new" className={buttonVariants() + " sm:ml-auto"}>
            <Plus className="h-4 w-4" aria-hidden /> Create EMI Schedule
          </Link>
        )}
      </FilterBar>
      <Card className="p-0">
        {items.length === 0 ? (
          <EmptyState
            title={filtered ? "No bookings match these filters" : "No EMI schedules yet"}
            description={
              filtered
                ? "Try different filters."
                : canAdd
                  ? "Create a schedule for a confirmed EMI booking. Instalments are entered explicitly."
                  : "Bookings with an EMI schedule appear here."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Bookings with an EMI schedule</caption>
              <THead>
                <tr>
                  <Th>Booking</Th>
                  <Th className="hidden lg:table-cell">Customer</Th>
                  <Th className="hidden text-right 2xl:table-cell">Instalments</Th>
                  <Th className="hidden text-right lg:table-cell">Missed</Th>
                  <Th className="hidden text-right 2xl:table-cell">Scheduled</Th>
                  <Th className="hidden text-right 2xl:table-cell">Paid</Th>
                  <Th className="text-right">Unpaid</Th>
                  <Th className="text-right">Overdue</Th>
                  <Th className="hidden lg:table-cell">Next due</Th>
                  <Th>EMI</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {items.map((r) => (
                  <Tr key={r.bookingId}>
                    <Td className="font-medium [overflow-wrap:anywhere]">
                      <Link
                        href={`/bookings/${r.bookingId}`}
                        className="text-primary hover:underline"
                      >
                        {[r.projectName, r.plotNo && `Plot ${r.plotNo}`]
                          .filter(Boolean)
                          .join(" · ") || "Booking"}
                      </Link>
                    </Td>
                    <Td label="Customer" className="hidden lg:table-cell">
                      {r.customerName ?? <span className="text-muted">Not visible</span>}
                    </Td>
                    <Td
                      label="Instalments"
                      className="hidden text-right tabular-nums 2xl:table-cell"
                    >
                      {r.instalmentCount}
                    </Td>
                    <Td label="Missed" className="hidden text-right tabular-nums lg:table-cell">
                      {r.missedTotal}
                    </Td>
                    <Td label="Scheduled" className="hidden text-right whitespace-nowrap tabular-nums 2xl:table-cell">
                      {r.amounts ? formatRupees(r.amounts.scheduledTotal) : "—"}
                    </Td>
                    <Td label="Paid" className="hidden text-right whitespace-nowrap tabular-nums 2xl:table-cell">
                      {r.amounts ? formatRupees(r.amounts.paidAmount) : "—"}
                    </Td>
                    <Td label="Unpaid" className="text-right whitespace-nowrap tabular-nums">
                      {r.amounts ? formatRupees(r.amounts.unpaidAmount) : "—"}
                    </Td>
                    <Td label="Overdue" className="text-right whitespace-nowrap tabular-nums">
                      {r.amounts ? (
                        <span
                          className={r.amounts.overdueCount > 0 ? "text-alert-ink font-medium" : ""}
                        >
                          {formatRupees(r.amounts.overdueAmount)}
                          <span className="text-muted ml-1 text-[12px]">
                            ({r.amounts.overdueCount})
                          </span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td label="Next due" className="hidden whitespace-nowrap lg:table-cell">
                      {r.amounts?.nextDueDate ? formatDay(r.amounts.nextDueDate) : "—"}
                    </Td>
                    <Td label="EMI">
                      <EmiColourBadge colour={r.colour} />
                    </Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-2">
                        {canRecordPayment && !r.amounts?.isClosed && (
                          <Link
                            href={`/payments/new?booking=${r.bookingId}`}
                            className={buttonVariants({ size: "sm" })}
                          >
                            <HandCoins className="h-4 w-4" aria-hidden />
                            <span className="sr-only md:not-sr-only">Record Payment</span>
                            <span className="sr-only md:hidden"> for this booking</span>
                          </Link>
                        )}
                        <Link
                          href={`/bookings/${r.bookingId}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <Eye className="h-4 w-4" aria-hidden />
                          <span className="sr-only md:not-sr-only">View</span>
                          <span className="sr-only"> EMI schedule</span>
                        </Link>
                      </div>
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
