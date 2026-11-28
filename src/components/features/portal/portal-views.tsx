import { CalendarClock, CreditCard, FileText, Landmark } from "lucide-react";
import Link from "next/link";
import { BookingStatusBadge } from "@/components/features/bookings/status";
import { EmiColourBadge, InstalmentStatusBadge } from "@/components/features/emi/emi-status";
import { ReceiptDownloadButton } from "@/components/features/receipts/receipt-actions";
import {
  Badge,
  buttonVariants,
  Card,
  CardHeader,
  EmptyState,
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
import { PAYMENT_PLAN_LABEL } from "@/lib/bookings";
import { formatDay, formatRupees } from "@/lib/format";
import type { PaymentView } from "@/lib/payments";
import type { EmiColour, EmiListItem } from "@/lib/emi";
import type { PortalBooking, PortalEmiBooking, PortalSummary } from "@/lib/portal";
import type { ReceiptView } from "@/lib/receipts";

/** A cancelled booking has no live EMI colour: say so instead of "Needs a rule". */
function PlanBadge({ closed, colour }: { closed: boolean; colour: EmiColour | null }) {
  return closed ? <Badge tone="blocked">Closed</Badge> : <EmiColourBadge colour={colour} />;
}

const monthOf = (ymd: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${ymd}T00:00:00Z`),
  );

/** Customer dashboard (BRD 8.3 "Customer": my plot(s), next EMI due, EMI status colour, last receipt, Pay Now). Real figures only. */
export function CustomerDashboard({
  summary,
  canPay,
}: {
  summary: PortalSummary;
  canPay: boolean;
}) {
  const due = summary.nextDue;
  return (
    <div className="space-y-4" data-testid="customer-dashboard">
      <div>
        <h1 className="text-page-title text-ink">Welcome, {summary.customerName}</h1>
        <p className="text-muted text-[14px]">Your plots, EMI status and receipts in one place.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          testId="w-plots"
          label="My plots"
          value={summary.bookingCount}
          caption={
            summary.plots.length
              ? summary.plots
                  .slice(0, 2)
                  .map((p) => `Plot ${p.plotNo ?? "—"}`)
                  .join(", ")
              : "No active booking"
          }
          icon={<Landmark className="h-5 w-5" />}
        />
        <StatCard
          testId="w-next-due"
          label="Next EMI due"
          value={due ? formatRupees(due.remainingAmount) : "None"}
          caption={
            due ? `${formatDay(due.dueDate)}${due.overdue ? " · overdue" : ""}` : "Nothing is due"
          }
          icon={<CalendarClock className="h-5 w-5" />}
          tone={due?.overdue ? "alert" : "info"}
        />
        <div
          data-testid="w-colour"
          className="rounded-card bg-card border-line shadow-card flex flex-col justify-center gap-1 border p-4"
        >
          <div className="text-muted text-[13px] font-medium">EMI status</div>
          {summary.hasEmi ? (
            <div className="flex flex-wrap items-center gap-2">
              <EmiColourBadge colour={summary.colour} />
              {summary.needsRule && summary.colour && (
                <span className="text-muted text-[12px]">+ one plan needs a rule</span>
              )}
            </div>
          ) : (
            <div className="text-ink text-[14px]">No EMI plan</div>
          )}
        </div>
        <StatCard
          testId="w-last-receipt"
          label="Last receipt"
          value={summary.lastReceipt ? formatRupees(summary.lastReceipt.amount) : "None"}
          caption={summary.lastReceipt ? summary.lastReceipt.receiptNo : "No receipt yet"}
          icon={<FileText className="h-5 w-5" />}
        />
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-card-title text-ink">Pay online</h2>
          <p className="text-muted text-[13px]">
            Pay an instalment or booking amount securely (test mode).
          </p>
        </div>
        {canPay ? (
          <Link
            href={
              due ? `/my/pay?booking=${due.bookingId}&instalment=${due.instalmentId}` : "/my/pay"
            }
            className={buttonVariants({ variant: "gold" })}
            data-testid="pay-now"
          >
            <CreditCard className="h-4 w-4" aria-hidden /> Pay Now
          </Link>
        ) : (
          <span className="text-muted text-[13px]">Online payment is not available for you.</span>
        )}
      </Card>
    </div>
  );
}

/** My Bookings (FR-CPT-001): own bookings only; the selling associate is never shown to the customer. */
export function MyBookingsView({ bookings }: { bookings: PortalBooking[] }) {
  if (bookings.length === 0)
    return (
      <Card className="p-0">
        <EmptyState title="No bookings yet" description="Your bookings will appear here." />
      </Card>
    );
  return (
    <ul className="grid gap-3 md:grid-cols-2" data-testid="my-bookings">
      {bookings.map((b) => (
        <li key={b.id}>
          <Card className="space-y-3" data-testid="my-booking">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-card-title text-ink">Plot {b.plotNo}</h2>
                <p className="text-muted text-[13px]">{b.projectName ?? "—"}</p>
              </div>
              <BookingStatusBadge status={b.displayStatus} />
            </div>
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <div>
                <dt className="text-muted text-[12px]">Payment plan</dt>
                <dd>{b.paymentPlan ? PAYMENT_PLAN_LABEL[b.paymentPlan] : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted text-[12px]">Booked on</dt>
                <dd>{b.bookedAt ? formatDay(b.bookedAt.slice(0, 10)) : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted text-[12px]">Paid so far</dt>
                <dd className="tabular-nums">
                  {formatRupees(b.totalPaid)} · {b.paymentCount} payment
                  {b.paymentCount === 1 ? "" : "s"}
                </dd>
              </div>
              <div>
                <dt className="text-muted text-[12px]">EMI</dt>
                <dd>
                  {b.emi ? (
                    <EmiColourBadge colour={b.emi.colour} />
                  ) : (
                    <span className="text-muted">No EMI plan</span>
                  )}
                </dd>
              </div>
            </dl>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** My EMI Status (FR-CPT-002): the plan month by month with the payment status against each month and the live colour. */
export function MyEmiView({ plans }: { plans: PortalEmiBooking[] }) {
  if (plans.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No EMI plan"
          description="When an EMI schedule is set up for your booking, each month appears here."
        />
      </Card>
    );
  return (
    <div className="space-y-4" data-testid="my-emi">
      {plans.map((p) => (
        <Card key={p.bookingId} className="space-y-3" data-testid="emi-plan">
          <CardHeader
            className="mb-0"
            title={`Plot ${p.plotNo ?? "—"}${p.projectName ? ` · ${p.projectName}` : ""}`}
            description={
              p.amounts
                ? `${p.amounts.instalmentCount} months · paid ${formatRupees(p.amounts.paidAmount)} of ${formatRupees(p.amounts.scheduledTotal)}`
                : undefined
            }
            action={<PlanBadge closed={!!p.amounts?.isClosed} colour={p.colour} />}
          />
          <ol className="divide-line divide-y" data-testid="emi-months">
            {p.instalments.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5"
                data-testid="emi-month"
              >
                <div className="min-w-0">
                  <div className="text-ink text-[14px] font-medium">
                    {monthOf(i.dueDate)}{" "}
                    <span className="text-muted font-normal">· No. {i.seq}</span>
                  </div>
                  <div className="text-muted text-[12px]">Due {formatDay(i.dueDate)}</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right text-[13px] tabular-nums">
                    <div>{formatRupees(i.amount)}</div>
                    {i.remainingAmount > 0 && i.paidAmount > 0 && (
                      <div className="text-muted text-[12px]">
                        {formatRupees(i.remainingAmount)} left
                      </div>
                    )}
                  </div>
                  <InstalmentStatusBadge status={i.status} />
                </div>
              </li>
            ))}
          </ol>
        </Card>
      ))}
    </div>
  );
}

/** My Receipts (FR-CPT-004): own money receipts with a PDF download (a short-lived signed link, audited). */
export function MyReceiptsView({
  receipts,
  total,
  page,
  pageSize,
  basePath,
  downloadBase,
}: {
  receipts: ReceiptView[];
  total: number;
  page: number;
  pageSize: number;
  basePath: string;
  downloadBase: string;
}) {
  if (receipts.length === 0)
    return (
      <Card className="p-0">
        <EmptyState title="No receipts yet" description="Your money receipts will appear here." />
      </Card>
    );
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="space-y-3">
      <ul className="space-y-3" data-testid="my-receipts">
        {receipts.map((r) => (
          <li key={r.id}>
            <Card
              className="flex flex-wrap items-center justify-between gap-3"
              data-testid="my-receipt"
            >
              <div className="min-w-0">
                <div className="text-ink text-[14px] font-semibold">{r.receiptNo}</div>
                <div className="text-muted text-[13px]">
                  {formatDay(r.snapshot.payment_date)}
                  {r.snapshot.project ? ` · ${r.snapshot.project}` : ""}
                  {r.snapshot.plot_no ? ` · Plot ${r.snapshot.plot_no}` : ""}
                  {r.snapshot.customer ? ` · ${r.snapshot.customer}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-ink text-[15px] font-semibold tabular-nums">
                  {formatRupees(r.amount)}
                </span>
                <ReceiptDownloadButton receiptId={r.id} size="sm" basePath={downloadBase} />
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <Pagination
        total={total}
        page={page}
        pages={pages}
        pageSize={pageSize}
        noun="receipt"
        href={(p) => (p > 1 ? `${basePath}?page=${p}` : basePath)}
      />
    </div>
  );
}

/** My Payments (Advisor, read-only): payments of the bookings the advisor sold (scope own / self_downline). */
export function AdvisorPaymentsView({
  payments,
  total,
  page,
  pageSize,
}: {
  payments: PaymentView[];
  total: number;
  page: number;
  pageSize: number;
}) {
  if (payments.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No payments yet"
          description="Payments recorded against bookings you sold appear here."
        />
      </Card>
    );
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="space-y-3">
      <TableContainer data-testid="advisor-payments">
        <Table cards>
          <THead>
            <Tr>
              <Th>Date</Th>
              <Th>Customer</Th>
              <Th className="hidden md:table-cell">Plot</Th>
              <Th className="hidden lg:table-cell">Type</Th>
              <Th className="hidden lg:table-cell">Mode</Th>
              <Th className="hidden xl:table-cell">Receipt</Th>
              <Th className="text-right">Amount</Th>
            </Tr>
          </THead>
          <TBody>
            {payments.map((p) => (
              <Tr key={p.id}>
                <Td label="Date" className="whitespace-nowrap">
                  {formatDay(p.paymentDate)}
                </Td>
                <Td cardTitle>
                  {p.customerName ?? <span className="text-muted">Not visible</span>}
                </Td>
                <Td label="Plot" className="hidden md:table-cell">
                  {p.projectName ? `${p.projectName} · ` : ""}
                  {p.plotNo ?? "—"}
                </Td>
                <Td label="Type" className="hidden lg:table-cell">
                  {p.paymentTypeLabel ?? "—"}
                </Td>
                <Td label="Mode" className="hidden lg:table-cell">
                  {p.paymentModeLabel ?? "—"}
                </Td>
                <Td label="Receipt" className="hidden xl:table-cell">
                  {p.receiptNo ?? "—"}
                </Td>
                <Td label="Amount" className="text-right tabular-nums">
                  {formatRupees(p.amount)}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </TableContainer>
      <Pagination
        total={total}
        page={page}
        pages={pages}
        pageSize={pageSize}
        noun="payment"
        href={(p) => (p > 1 ? `/my/payments?page=${p}` : "/my/payments")}
      />
    </div>
  );
}

/** My EMI (Advisor, read-only): the EMI health of bookings the advisor sold. */
export function AdvisorEmiView({
  items,
  total,
  page,
  pageSize,
}: {
  items: EmiListItem[];
  total: number;
  page: number;
  pageSize: number;
}) {
  if (items.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No EMI plans"
          description="EMI plans of bookings you sold appear here."
        />
      </Card>
    );
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="space-y-3">
      <TableContainer data-testid="advisor-emi">
        <Table cards>
          <THead>
            <Tr>
              <Th>Customer</Th>
              <Th className="hidden sm:table-cell">Plot</Th>
              <Th>EMI status</Th>
              <Th className="hidden md:table-cell">Missed</Th>
              <Th className="hidden md:table-cell">Next due</Th>
              <Th className="text-right">Paid</Th>
            </Tr>
          </THead>
          <TBody>
            {items.map((e) => (
              <Tr key={e.bookingId}>
                <Td>{e.customerName ?? <span className="text-muted">Not visible</span>}</Td>
                <Td label="Plot" className="hidden sm:table-cell">
                  {e.projectName ? `${e.projectName} · ` : ""}
                  {e.plotNo ?? "—"}
                </Td>
                <Td label="EMI status">
                  <PlanBadge closed={!!e.amounts?.isClosed} colour={e.colour} />
                </Td>
                <Td label="Missed" className="hidden md:table-cell">
                  {e.missedTotal}
                </Td>
                <Td label="Next due" className="hidden md:table-cell">
                  {e.amounts?.nextDueDate ? formatDay(e.amounts.nextDueDate) : "—"}
                </Td>
                <Td label="Paid" className="text-right tabular-nums">
                  {e.amounts ? formatRupees(e.amounts.paidAmount) : "—"}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </TableContainer>
      <Pagination
        total={total}
        page={page}
        pages={pages}
        pageSize={pageSize}
        noun="plan"
        href={(p) => (p > 1 ? `/my/emi?page=${p}` : "/my/emi")}
      />
    </div>
  );
}
