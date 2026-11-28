import { CalendarCheck, Clock, Plus } from "lucide-react";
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
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import {
  BOOKING_DISPLAY_LABEL,
  BOOKING_FILTER_STATUSES,
  PAYMENT_PLAN_LABEL,
  type BookingView,
} from "@/lib/bookings";
import { formatDate } from "@/lib/format";
import { fmtNumber } from "@/lib/plots";
import { BookingActions } from "./booking-actions";
import { BookingStatusBadge } from "./status";

export type BookingFilterValues = {
  project?: string;
  status?: string;
  from?: string;
  to?: string;
  page: number;
};

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });

/** Sub-navigation shared by the booking screens (Booking List · Reservations). */
export function BookingTabs({ active }: { active: "list" | "reservations" }) {
  return (
    <LinkTabs
      label="Booking sections"
      tabs={[
        { href: "/bookings", label: "Booking List", active: active === "list" },
        {
          href: "/bookings/reservations",
          label: "Reservations",
          active: active === "reservations",
        },
      ]}
    />
  );
}

/**
 * Booking List (P13 / FR-BKG-006) and Reservations (P12 / FR-BKG-002) — one table, two modes. The "associate" filter
 * waits for the associate hierarchy (Week 4); "payment status" waits for Payments (Week 3).
 */
export function BookingsView({
  mode,
  bookings,
  total,
  pageSize,
  filters,
  projects,
  canAdd,
  canEdit,
  basePath,
}: {
  mode: "list" | "reservations";
  bookings: BookingView[];
  total: number;
  pageSize: number;
  filters: BookingFilterValues;
  projects: { id: string; name: string }[];
  canAdd: boolean;
  canEdit: boolean;
  basePath: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["project", "status", "from", "to"] as const)
      if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(filters.project || filters.status || filters.from || filters.to);
  const statuses =
    mode === "reservations" ? (["reserved", "expired"] as const) : BOOKING_FILTER_STATUSES;

  return (
    <>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="bf-project">
            <Select id="bf-project" name="project" defaultValue={filters.project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-36">
          <Field label="Status" htmlFor="bf-status">
            <Select id="bf-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">Any</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {BOOKING_DISPLAY_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Reserved from" htmlFor="bf-from">
            <Input id="bf-from" name="from" type="date" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Reserved to" htmlFor="bf-to">
            <Input id="bf-to" name="to" type="date" defaultValue={filters.to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canAdd && (
          <Link
            href="/bookings/new"
            className={buttonVariants({ variant: "gold" }) + " sm:ml-auto"}
          >
            <Plus className="h-4 w-4" aria-hidden /> New Booking
          </Link>
        )}
      </FilterBar>

      <Card className="p-0">
        {bookings.length === 0 ? (
          <EmptyState
            title={
              filtered
                ? "Nothing matches these filters"
                : mode === "reservations"
                  ? "No reservations"
                  : "No bookings yet"
            }
            description={
              filtered
                ? "Try different filters."
                : canAdd
                  ? "Reserve an available plot for a customer to get started."
                  : "Bookings you are allowed to see will appear here."
            }
            action={
              !filtered && canAdd ? (
                <Link href="/bookings/new" className={buttonVariants({ variant: "outline" })}>
                  <Plus className="h-4 w-4" aria-hidden /> New Booking
                </Link>
              ) : undefined
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">
                {mode === "reservations" ? "Reservations" : "Bookings"}
              </caption>
              <THead>
                <tr>
                  <Th>Plot</Th>
                  <Th className="hidden md:table-cell">Customer</Th>
                  <Th className="hidden lg:table-cell">Selling associate</Th>
                  <Th>Status</Th>
                  <Th>{mode === "reservations" ? "Reserved until" : "Plan"}</Th>
                  <Th className="text-right">Rate</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {bookings.map((b) => (
                  <Tr key={b.id}>
                    <Td>
                      <Link
                        href={`/bookings/${b.id}`}
                        className="text-primary font-medium [overflow-wrap:anywhere] hover:underline"
                      >
                        {b.projectName ? `${b.projectName} · ` : ""}Plot {b.plotNo}
                      </Link>
                      <div className="text-muted text-[12px] max-md:hidden md:hidden">
                        {b.customerName ?? "Customer not visible"}
                      </div>
                      <div className="text-muted text-[12px]">{formatDate(b.reservedAt)}</div>
                    </Td>
                    <Td label="Customer" className="hidden md:table-cell">
                      {b.customerName ?? <span className="text-muted">Not visible</span>}
                    </Td>
                    <Td
                      label="Selling associate"
                      className="hidden lg:table-cell"
                      data-testid="booking-associate"
                    >
                      {b.associateName ?? <span className="text-muted">Company sale</span>}
                    </Td>
                    <Td label="Status">
                      <BookingStatusBadge status={b.displayStatus} />
                    </Td>
                    <Td
                      label={mode === "reservations" ? "Reserved until" : "Plan"}
                      className="whitespace-nowrap"
                    >
                      {mode === "reservations" ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="text-muted h-3.5 w-3.5" aria-hidden />
                          {fmtWhen(b.reservedUntil)}
                        </span>
                      ) : b.paymentPlan ? (
                        PAYMENT_PLAN_LABEL[b.paymentPlan]
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td label="Rate" className="text-right">
                      {fmtNumber(b.rate)}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <BookingActions booking={b} canAdd={canAdd} canEdit={canEdit} compact />
                        {b.displayStatus !== "reserved" && b.displayStatus !== "expired" && (
                          <Link
                            href={`/bookings/${b.id}`}
                            className={buttonVariants({ variant: "outline", size: "sm" })}
                          >
                            <CalendarCheck className="h-4 w-4" aria-hidden />
                            <span className="sr-only xl:not-sr-only">
                              View<span className="sr-only"> plot {b.plotNo}</span>
                            </span>
                          </Link>
                        )}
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
        noun={mode === "reservations" ? "reservation" : "booking"}
        href={link}
      />
    </>
  );
}
