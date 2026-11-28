import { Ban, Eye, Plus } from "lucide-react";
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
  SearchSelect,
  Select,
  StatCard,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Truncate,
  Tr,
} from "@/components/ui";
import {
  CASE_ORIGIN_LABEL,
  CASE_STATE_LABEL,
  CASE_STATES,
  type CaseListItem,
} from "@/lib/cancellations";
import { ExportButtons } from "@/components/features/shared/export-buttons";
import { formatDate, formatRupees } from "@/lib/format";
import { CaseStateBadge } from "./case-status";
import { RefundStatusBadge } from "./refund-status";

/**
 * Cancellations (Table 14 P14): cancellation cases with their state, the CALCULATED refund and, for a COMPLETED case, the derived refund status
 * (from the cancellation_refund_summary view; it is not a case state). Filters: state, project, customer, opened date. Opening, approving,
 * withdrawing and Cancel & Release are Super Admin only; refund parts are recorded on the case page.
 */
export function CancellationsView({
  cases,
  total,
  pageSize,
  page,
  state,
  project,
  q: term,
  from,
  to,
  projects = [],
  canOpen,
  basePath = "/cancellations",
}: {
  cases: CaseListItem[];
  total: number;
  pageSize: number;
  page: number;
  state?: string;
  project?: string;
  q?: string;
  from?: string;
  to?: string;
  projects?: { id: string; name: string }[];
  canOpen: boolean;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const active = { state, project, q: term, from, to };
  const filtered = !!(state || project || term || from || to);
  const link = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(active)) if (v) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label={filtered ? "Cases matching filters" : "Cancellation cases"}
          value={total}
          icon={<Ban className="h-5 w-5" />}
        />
      </div>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-56">
          <Field label="State" htmlFor="cf-state">
            <Select id="cf-state" name="state" defaultValue={state ?? ""}>
              <option value="">All states</option>
              {CASE_STATES.map((s) => (
                <option key={s} value={s}>
                  {CASE_STATE_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="cf-project">
            <SearchSelect
              id="cf-project"
              name="project"
              clearLabel="All projects"
              placeholder="Search projects…"
              defaultValue={project ?? ""}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          </Field>
        </div>
        <div className="w-full sm:w-52">
          <Field label="Customer" htmlFor="cf-q">
            <Input
              id="cf-q"
              name="q"
              maxLength={60}
              defaultValue={term}
              placeholder="Customer name"
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Opened from" htmlFor="cf-from">
            <Input id="cf-from" name="from" type="date" defaultValue={from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Opened to" htmlFor="cf-to">
            <Input id="cf-to" name="to" type="date" defaultValue={to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canOpen && (
          <Link href="/cancellations/new" className={buttonVariants() + " sm:ml-auto"}>
            <Plus className="h-4 w-4" aria-hidden /> Open Cancellation
          </Link>
        )}
      </FilterBar>
      <div className="mb-3 flex justify-end">
        <ExportButtons endpoint="/cancellations" params={active} />
      </div>
      <Card className="p-0">
        {cases.length === 0 ? (
          <EmptyState
            title={filtered ? "No cases match these filters" : "No cancellation cases yet"}
            description={
              filtered
                ? "Try different filters."
                : canOpen
                  ? "Open a case for a reserved or booked booking."
                  : "Cancellation cases you are allowed to see will appear here."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Cancellation cases</caption>
              <THead>
                <tr>
                  <Th>Opened</Th>
                  <Th>Booking</Th>
                  <Th className="hidden md:table-cell">Customer</Th>
                  <Th>State</Th>
                  <Th className="text-right">Amount paid</Th>
                  <Th className="text-right">Deductions</Th>
                  <Th className="text-right">Refund</Th>
                  <Th className="hidden md:table-cell">Refund status</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {cases.map((c) => (
                  <Tr key={c.id}>
                    <Td label="Opened" className="sm:whitespace-nowrap">
                      {formatDate(c.initiatedAt)}
                    </Td>
                    <Td cardTitle className="[overflow-wrap:anywhere]">
                      <Link
                        href={`/bookings/${c.bookingId}`}
                        className="text-primary hover:underline"
                      >
                        {[c.projectName, c.plotNo && `Plot ${c.plotNo}`]
                          .filter(Boolean)
                          .join(" · ") || "Booking"}
                      </Link>
                      <div className="text-muted text-[12px]">
                        {c.bookingStatusAtOpen === "booked" ? "Booked" : "Reserved"} ·{" "}
                        {CASE_ORIGIN_LABEL[c.origin]}
                      </div>
                    </Td>
                    <Td label="Customer" className="hidden md:table-cell">
                      {c.customerName ? (
                        <Truncate>{c.customerName}</Truncate>
                      ) : (
                        <span className="text-muted">Not visible</span>
                      )}
                    </Td>
                    <Td label="State">
                      <CaseStateBadge state={c.state} />
                    </Td>
                    <Td label="Amount paid" className="text-right whitespace-nowrap tabular-nums">
                      {formatRupees(c.paidTotal)}
                    </Td>
                    <Td label="Deductions" className="text-right whitespace-nowrap tabular-nums">
                      {formatRupees(c.totalDeductions)}
                    </Td>
                    <Td
                      label="Refund"
                      className="text-right font-medium whitespace-nowrap tabular-nums"
                    >
                      {c.refundAmount === null ? (
                        <span className="text-muted">On hold</span>
                      ) : (
                        formatRupees(c.refundAmount)
                      )}
                    </Td>
                    <Td label="Refund status" className="hidden md:table-cell">
                      {c.refundStatus ? (
                        <>
                          <RefundStatusBadge status={c.refundStatus} />
                          <div className="text-muted text-[12px] tabular-nums">
                            {formatRupees(c.refundedAmount ?? 0)} of{" "}
                            {formatRupees(c.refundAmount ?? 0)}
                          </div>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td className="text-right">
                      <Link
                        href={`/cancellations/${c.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only md:not-sr-only">View</span>
                        <span className="sr-only"> cancellation case</span>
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
        page={page}
        pages={pages}
        pageSize={pageSize}
        noun="case"
        href={link}
      />
    </>
  );
}
