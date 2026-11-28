"use client";

import {
  AlertTriangle,
  BookOpenText,
  CircleDollarSign,
  Eye,
  HandCoins,
  IndianRupee,
  Percent,
  Plus,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  DetailItem,
  Dialog,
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
import { api, ApiError } from "@/lib/api-client";
import { cachedGet, peekCached } from "@/lib/fetch-cache";
import { cn } from "@/lib/cn";
import { formatDay, formatRupees } from "@/lib/format";
import type { OutstandingRow } from "@/lib/outstanding";
import {
  COLLECT_STATUS_LABEL,
  COLLECT_STATUSES,
  collectShareMessage,
  type CollectFilters,
  type CollectRow,
  type CollectStatus,
  type CollectSummary,
} from "@/lib/payment-collect";
import type { PaymentView } from "@/lib/payments";
import { ShareLinkButton, type ShareTarget } from "../shared/share-link";

const STATUS_TONE: Record<CollectStatus, "overdue" | "neutral" | "partial" | "paid" | "blocked"> = {
  overdue: "overdue",
  unpaid: "neutral",
  partial: "partial",
  paid: "paid",
  price_not_set: "blocked",
};
const BAR: Record<CollectStatus, string> = {
  overdue: "bg-alert",
  unpaid: "bg-muted",
  partial: "bg-pending",
  paid: "bg-success",
  price_not_set: "bg-line",
};
const money = (n: number | null) => (n === null ? "Price not set" : formatRupees(n));

function shareTarget(r: CollectRow): ShareTarget | null {
  if (r.status === "paid" || r.status === "price_not_set") return null;
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_APP_URL ?? "");
  return {
    title: `Share payment link — ${r.customerName ?? "Customer"}`,
    url: `${origin}/my/pay?booking=${r.bookingId}`,
    subject: `Payment due for ${[r.projectName, r.plotNo ? `Plot ${r.plotNo}` : null].filter(Boolean).join(" · ") || "your booking"}`,
    message: collectShareMessage(r, formatRupees),
    phone: r.customerPhone,
    email: r.customerEmail,
  };
}

/**
 * Payments › Payment Collect: KPI cards (billed, collected, remaining, overdue, collection %), the status split, filters, and one row per booked
 * booking with View details (payment history), Record payment, Share payment link (WhatsApp / Email / Copy) and the customer ledger.
 */
export function PaymentCollectView({
  items,
  total,
  pageSize,
  summary,
  filters,
  projects,
  canRecord,
  basePath = "/payments/collect",
}: {
  items: CollectRow[];
  total: number;
  pageSize: number;
  summary: CollectSummary;
  filters: CollectFilters & { page: number };
  projects: { id: string; name: string }[];
  canRecord: boolean;
  /** The screen's own path (dev-preview fixtures use another one). */
  basePath?: string;
}) {
  const [detail, setDetail] = useState<CollectRow | null>(null);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const qs = (o: Partial<CollectFilters & { page: number }>) => {
    const m = { ...filters, ...o };
    const p = new URLSearchParams();
    if (m.q) p.set("q", m.q);
    if (m.project) p.set("project", m.project);
    if (m.status) p.set("status", m.status);
    if (m.page && m.page > 1) p.set("page", String(m.page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(filters.q || filters.project || filters.status);

  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="collect-kpis">
        <StatCard
          label="Total billed"
          value={formatRupees(summary.billed)}
          caption={`${summary.bookings} booked booking${summary.bookings === 1 ? "" : "s"}`}
          icon={<IndianRupee className="h-5 w-5" />}
          testId="kpi-billed"
        />
        <StatCard
          label="Collected"
          value={formatRupees(summary.collected)}
          icon={<Wallet className="h-5 w-5" />}
          tone="info"
          testId="kpi-collected"
        />
        <StatCard
          label="Remaining"
          value={formatRupees(summary.remaining)}
          icon={<HandCoins className="h-5 w-5" />}
          tone="gold"
          testId="kpi-remaining"
        />
        <StatCard
          label="Overdue"
          value={formatRupees(summary.overdue)}
          caption={`${summary.overdueBookings} booking${summary.overdueBookings === 1 ? "" : "s"}`}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="alert"
          testId="kpi-overdue"
        />
        <StatCard
          label="Collection rate"
          value={summary.collectionPct === null ? "—" : `${summary.collectionPct}%`}
          icon={<Percent className="h-5 w-5" />}
          testId="kpi-rate"
        />
      </div>

      <Card className="mb-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="text-card-title">Collection status</h2>
          <span className="text-muted text-[13px]">Click a status to filter</span>
        </div>
        {summary.bookings > 0 && (
          <div
            className="bg-table-head flex h-3 overflow-hidden rounded-full"
            role="img"
            aria-label={COLLECT_STATUSES.map(
              (s) => `${COLLECT_STATUS_LABEL[s]} ${summary.byStatus[s]}`,
            ).join(", ")}
          >
            {COLLECT_STATUSES.map((s) =>
              summary.byStatus[s] ? (
                <span
                  key={s}
                  className={BAR[s]}
                  style={{ width: `${(summary.byStatus[s] / summary.bookings) * 100}%` }}
                />
              ) : null,
            )}
          </div>
        )}
        <ul className="mt-3 flex flex-wrap gap-2" data-testid="collect-status-chips">
          {COLLECT_STATUSES.map((s) => (
            <li key={s}>
              <Link
                href={qs({ status: filters.status === s ? undefined : s, page: 1 })}
                aria-current={filters.status === s ? "true" : undefined}
                className={cn(
                  "border-line inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[13px]",
                  filters.status === s ? "border-primary bg-primary-soft" : "hover:bg-table-head",
                )}
              >
                <span className={cn("h-2.5 w-2.5 rounded-full", BAR[s])} aria-hidden />
                {COLLECT_STATUS_LABEL[s]}
                <span className="font-semibold tabular-nums">{summary.byStatus[s]}</span>
              </Link>
            </li>
          ))}
        </ul>
        {summary.byStatus.price_not_set > 0 && (
          <p className="text-muted mt-3 text-[13px]">
            Totals use a placeholder price basis (area × rate − discount, client to confirm).
            Bookings without a price are not counted.
          </p>
        )}
      </Card>

      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-56">
          <Field label="Customer or plot" htmlFor="pc-q">
            <Input
              id="pc-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Name or plot number"
            />
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="pc-project">
            <Select id="pc-project" name="project" defaultValue={filters.project ?? ""}>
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
          <Field label="Status" htmlFor="pc-status">
            <Select id="pc-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">All</option>
              {COLLECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {COLLECT_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          {canRecord && (
            <Link href="/payments/new" className={buttonVariants({})}>
              <Plus className="h-4 w-4" /> Record payment
            </Link>
          )}
        </div>
      </FilterBar>

      <Card className="p-0">
        {items.length === 0 ? (
          <EmptyState
            title={filtered ? "No bookings match these filters" : "No booked bookings yet"}
            description={
              filtered
                ? "Try another status, project or search."
                : "Collections appear here once a booking is confirmed."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Payment collection per booking</caption>
              <THead>
                <tr>
                  <Th>Customer</Th>
                  <Th className="hidden md:table-cell">Plot</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Total price</Th>
                  <Th className="hidden text-right sm:table-cell">Collected</Th>
                  <Th className="text-right">Remaining</Th>
                  <Th>Next due</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {items.map((r) => (
                  <Tr key={r.bookingId} data-testid="collect-row">
                    <Td>
                      <div className="font-medium [overflow-wrap:anywhere]">
                        {r.customerName ?? "—"}
                      </div>
                      <div className="text-muted text-[12px]">{r.customerPhone ?? "No mobile"}</div>
                    </Td>
                    <Td label="Plot" className="hidden md:table-cell">
                      <div>{r.plotNo ?? "—"}</div>
                      <div className="text-muted text-[12px]">{r.projectName}</div>
                    </Td>
                    <Td label="Status">
                      <Badge tone={STATUS_TONE[r.status]} dot data-testid="collect-status">
                        {COLLECT_STATUS_LABEL[r.status]}
                      </Badge>
                    </Td>
                    <Td label="Total price" className="text-right tabular-nums">
                      {money(r.totalPrice)}
                    </Td>
                    <Td label="Collected" className="hidden text-right tabular-nums sm:table-cell">
                      {formatRupees(r.totalPaid)}
                    </Td>
                    <Td label="Remaining" className="text-right font-semibold tabular-nums">
                      {r.outstanding === null ? "—" : formatRupees(Math.max(r.outstanding, 0))}
                      {r.overdueAmount > 0 && (
                        <div className="text-alert-ink text-[12px] font-normal">
                          {formatRupees(r.overdueAmount)} overdue
                        </div>
                      )}
                    </Td>
                    <Td label="Next due" className="whitespace-nowrap">
                      {r.nextDueDate ? formatDay(r.nextDueDate) : "—"}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetail(r)}
                          aria-label={`View details for ${r.customerName ?? "booking"}`}
                          data-testid="collect-view"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <ShareLinkButton
                          target={shareTarget(r)}
                          iconOnly
                          label={`Share payment link with ${r.customerName ?? "customer"}`}
                          disabledReason={
                            r.status === "paid"
                              ? "Fully paid: nothing to collect."
                              : r.status === "price_not_set"
                                ? "The price is not set, so no amount can be requested."
                                : undefined
                          }
                          testId="collect-share"
                        />
                        {canRecord && (
                          <Link
                            href={`/payments/new?booking=${r.bookingId}`}
                            className={buttonVariants({ size: "sm" })}
                            aria-label={`Record payment for ${r.customerName ?? "booking"}`}
                            data-testid="collect-record"
                          >
                            <CircleDollarSign className="h-4 w-4" />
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
        noun="booking"
        href={(page) => qs({ page })}
      />

      {detail && (
        <CollectDetailDialog row={detail} canRecord={canRecord} onClose={() => setDetail(null)} />
      )}
    </>
  );
}

function CollectDetailDialog({
  row,
  canRecord,
  onClose,
}: {
  row: CollectRow;
  canRecord: boolean;
  onClose: () => void;
}) {
  type Detail = { summary: OutstandingRow; payments: PaymentView[] };
  const cacheKey = `collect-detail:${row.bookingId}`;
  // re-opening the same row within 30 s shows the cached detail at once (no second request); the row summary covers the first load
  const [data, setData] = useState<Detail | null>(() => peekCached<Detail>(cacheKey) ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    cachedGet(cacheKey, () => api<Detail>(`/payments/collect/${row.bookingId}`), 30_000)
      .then((r) => !cancelled && setData(r))
      .catch((e) => !cancelled && setError(e instanceof ApiError ? e.message : "Could not load."));
    return () => {
      cancelled = true;
    };
  }, [row.bookingId, cacheKey]);
  const s = data?.summary ?? row;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`Collection — ${row.customerName ?? "Booking"}`}
      footer={
        <>
          <Link
            href={`/bookings/${row.bookingId}`}
            className={buttonVariants({ variant: "outline" })}
          >
            Open booking
          </Link>
          {row.customerId && (
            <Link
              href={`/customers/${row.customerId}/ledger`}
              className={buttonVariants({ variant: "outline" })}
            >
              <BookOpenText className="h-4 w-4" /> Ledger
            </Link>
          )}
          {canRecord && (
            <Link href={`/payments/new?booking=${row.bookingId}`} className={buttonVariants({})}>
              <Plus className="h-4 w-4" /> Record payment
            </Link>
          )}
        </>
      }
    >
      <div className="space-y-4" data-testid="collect-detail">
        {error && <Alert tone="error">{error}</Alert>}
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
          <DetailItem label="Project · Plot">
            {[row.projectName, row.plotNo].filter(Boolean).join(" · ") || "—"}
          </DetailItem>
          <DetailItem label="Payment plan">
            {s.paymentPlan === "emi" ? "EMI" : s.paymentPlan === "full" ? "Full payment" : "—"}
          </DetailItem>
          <DetailItem label="Status">
            <Badge tone={STATUS_TONE[row.status]} dot>
              {COLLECT_STATUS_LABEL[row.status]}
            </Badge>
          </DetailItem>
          <DetailItem label="Total price">{money(s.totalPrice)}</DetailItem>
          <DetailItem label="Collected">{formatRupees(s.totalPaid)}</DetailItem>
          <DetailItem label="Penalty">{formatRupees(s.penaltyTotal)}</DetailItem>
          <DetailItem label="Remaining">
            {s.outstanding === null ? "—" : formatRupees(Math.max(s.outstanding, 0))}
          </DetailItem>
          <DetailItem label="Overdue">{formatRupees(s.overdueAmount)}</DetailItem>
          <DetailItem label="Next due">{s.nextDueDate ? formatDay(s.nextDueDate) : "—"}</DetailItem>
        </dl>
        <div>
          <h3 className="text-card-title mb-2">Payment history</h3>
          {!data && !error && <p className="text-muted text-[13px]">Loading payments…</p>}
          {data && data.payments.length === 0 && (
            <p className="text-muted text-[13px]">No payment recorded yet.</p>
          )}
          {data && data.payments.length > 0 && (
            <ul
              className="divide-line border-line divide-y rounded-lg border"
              data-testid="collect-history"
            >
              {data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <Link
                      href={`/payments/${p.id}`}
                      className="text-primary font-medium hover:underline"
                    >
                      {formatRupees(p.amount)}
                    </Link>
                    <div className="text-muted text-[12px] [overflow-wrap:anywhere]">
                      {[formatDay(p.paymentDate), p.paymentModeLabel, p.txnRef && `UTR ${p.txnRef}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  {p.receiptNo && <Badge tone="paid">{p.receiptNo}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}
