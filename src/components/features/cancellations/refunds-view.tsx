import { Eye, HandCoins, Undo2 } from "lucide-react";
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
  Tr,
} from "@/components/ui";
import { REFUND_STATUS_LABEL, REFUND_STATUSES, type CaseListItem } from "@/lib/cancellations";
import { formatDay, formatRupees } from "@/lib/format";
import { todayIst } from "@/lib/validators";
import { RefundStatusBadge } from "./refund-status";

export type RefundFilterValues = {
  status?: string;
  project?: string;
  q?: string;
  from?: string;
  to?: string;
  page: number;
};
export type RefundRow = CaseListItem & { approvedAmount: number };

/**
 * Refunds (BRD P19, CAN-002): every COMPLETED cancellation with its approved / refunded / remaining amounts and derived status. Recording a refund
 * part reuses the existing refund flow on the case page (Super Admin or a role holding cancellation.record_refund; the database enforces it):
 * the row's action is "Record refund" for those who may, otherwise "View". No second write path exists here.
 */
export function RefundsView({
  refunds,
  total,
  pageSize,
  filters,
  totals,
  projects = [],
  canRecord,
  basePath = "/refunds",
}: {
  refunds: RefundRow[];
  total: number;
  pageSize: number;
  filters: RefundFilterValues;
  totals: { approved: number; refunded: number; remaining: number };
  projects?: { id: string; name: string }[];
  canRecord: boolean;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const active = {
    status: filters.status,
    project: filters.project,
    q: filters.q,
    from: filters.from,
    to: filters.to,
  };
  const filtered = Object.values(active).some(Boolean);
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(active)) if (v) p.set(k, v);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        <StatCard
          label={filtered ? "Refund cases matching filters" : "Refund cases"}
          value={total}
          icon={<Undo2 className="h-5 w-5" />}
          testId="refund-count"
        />
        <StatCard
          label="Approved"
          value={formatRupees(totals.approved)}
          icon={<HandCoins className="h-5 w-5" />}
          tone="info"
          testId="refund-approved"
        />
        <StatCard
          label="Refunded"
          value={formatRupees(totals.refunded)}
          icon={<HandCoins className="h-5 w-5" />}
          testId="refund-refunded"
        />
        <StatCard
          label="Remaining"
          value={formatRupees(totals.remaining)}
          icon={<HandCoins className="h-5 w-5" />}
          tone="gold"
          testId="refund-remaining"
        />
      </div>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-48">
          <Field label="Refund status" htmlFor="rfd-status">
            <Select id="rfd-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">All statuses</option>
              {REFUND_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {REFUND_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="rfd-project">
            <SearchSelect
              id="rfd-project"
              name="project"
              clearLabel="All projects"
              placeholder="Search projects…"
              defaultValue={filters.project ?? ""}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          </Field>
        </div>
        <div className="w-full sm:w-52">
          <Field label="Customer" htmlFor="rfd-q">
            <Input
              id="rfd-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Customer name"
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Released from" htmlFor="rfd-from">
            <Input
              id="rfd-from"
              name="from"
              type="date"
              max={filters.to ?? todayIst()}
              defaultValue={filters.from}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Released to" htmlFor="rfd-to">
            <Input
              id="rfd-to"
              name="to"
              type="date"
              min={filters.from}
              max={todayIst()}
              defaultValue={filters.to}
            />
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
        {refunds.length === 0 ? (
          <EmptyState
            title={filtered ? "No refunds match these filters" : "No refunds yet"}
            description={
              filtered
                ? "Try different filters."
                : "A refund appears here once a cancellation has been completed (Cancel & Release)."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Refunds</caption>
              <THead>
                <tr>
                  <Th>Released</Th>
                  <Th>Customer</Th>
                  <Th className="hidden lg:table-cell">Project · Plot</Th>
                  <Th>Status</Th>
                  <Th className="hidden text-right md:table-cell">Approved</Th>
                  <Th className="hidden text-right md:table-cell">Refunded</Th>
                  <Th className="text-right">Remaining</Th>
                  <Th>Last paid</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Action</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {refunds.map((r) => {
                  const due = (r.remainingAmount ?? 0) > 0;
                  const place = [r.projectName, r.plotNo && `Plot ${r.plotNo}`]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <Tr key={r.id}>
                      <Td label="Released" className="sm:whitespace-nowrap">
                        {r.executedAt ? formatDay(r.executedAt.slice(0, 10)) : "—"}
                      </Td>
                      <Td cardTitle className="[overflow-wrap:anywhere]">
                        {r.customerName ?? <span className="text-muted">Not visible</span>}
                        <div className="text-muted text-[12px] max-md:hidden lg:hidden">
                          {place}
                        </div>
                      </Td>
                      <Td label="Project · Plot" className="hidden lg:table-cell">
                        <Link
                          href={`/bookings/${r.bookingId}`}
                          className="text-primary hover:underline"
                        >
                          {place || "Booking"}
                        </Link>
                      </Td>
                      <Td label="Status">
                        {r.refundStatus && <RefundStatusBadge status={r.refundStatus} />}
                      </Td>
                      <Td
                        label="Approved"
                        className="hidden text-right whitespace-nowrap tabular-nums md:table-cell"
                      >
                        {formatRupees(r.approvedAmount)}
                      </Td>
                      <Td
                        label="Refunded"
                        className="hidden text-right whitespace-nowrap tabular-nums md:table-cell"
                      >
                        {formatRupees(r.refundedAmount ?? 0)}
                      </Td>
                      <Td
                        label="Remaining"
                        className="text-right font-medium whitespace-nowrap tabular-nums"
                      >
                        {formatRupees(r.remainingAmount ?? 0)}
                      </Td>
                      <Td label="Last paid" className="whitespace-nowrap">
                        {r.lastRefundOn ? formatDay(r.lastRefundOn) : "—"}
                      </Td>
                      <Td className="text-right">
                        <Link
                          href={`/cancellations/${r.id}`}
                          className={buttonVariants({
                            variant: canRecord && due ? "primary" : "outline",
                            size: "sm",
                          })}
                        >
                          <Eye className="h-4 w-4" aria-hidden />
                          <span className="sr-only md:not-sr-only">
                            {canRecord && due ? "Record refund" : "View"}
                          </span>
                          <span className="sr-only">
                            {" "}
                            refund for {r.customerName ?? "customer"}
                          </span>
                        </Link>
                      </Td>
                    </Tr>
                  );
                })}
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
        noun="refund"
        href={link}
      />
    </>
  );
}
