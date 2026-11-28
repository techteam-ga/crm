import { Award, HandCoins, IndianRupee, Network, UserCheck } from "lucide-react";
import Link from "next/link";
import {
  Badge,
  Card,
  EmptyState,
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
import { formatDate, formatRupees } from "@/lib/format";
import {
  COMMISSION_STATUS_LABEL,
  COMMISSION_TYPE_LABEL,
  type CommissionLine,
  type CommissionStatus,
  type CommissionTotals,
  type CommissionType,
} from "@/lib/sales-team";

const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
const TYPE_TONE: Record<CommissionType, "primary" | "reserved" | "gold" | "neutral"> = {
  direct: "primary",
  leadership: "reserved",
  incentive: "gold",
  sponsor: "neutral",
};
export const commissionStatusTone = (s: CommissionStatus) =>
  s === "paid" ? "paid" : s === "in_payout" ? "partial" : "pending";

/** Commission lines (P29 / P30): direct, leadership, incentive and investor-sponsor lines kept separate (FR-PAY-004). Presentational. */
export function CommissionTable({
  lines,
  showEarner = true,
  showType = true,
  emptyTitle = "No commission yet",
  emptyDescription = "Commission appears here when a booking with a selling associate is confirmed.",
}: {
  lines: CommissionLine[];
  showEarner?: boolean;
  /** false on a list that holds one type only (Incentives) */
  showType?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (lines.length === 0)
    return (
      <Card className="p-0">
        <EmptyState title={emptyTitle} description={emptyDescription} />
      </Card>
    );
  return (
    <Card className="p-0">
      <TableContainer flush>
        <Table cards>
          <caption className="sr-only">Commission lines</caption>
          <THead>
            <tr>
              {showEarner && <Th>Associate</Th>}
              {showType && <Th>Type</Th>}
              <Th className="hidden md:table-cell">Source</Th>
              {showType && <Th className="hidden text-right lg:table-cell">Rate</Th>}
              {showType && <Th className="hidden text-right sm:table-cell">Base</Th>}
              <Th className="text-right">Amount</Th>
              <Th>Status</Th>
              <Th>Date</Th>
            </tr>
          </THead>
          <TBody>
            {lines.map((l) => (
              <Tr key={l.id} data-testid="commission-row">
                {showEarner && (
                  <Td cardTitle>
                    <Link
                      href={`/associates/${l.associateId}`}
                      className="text-primary font-medium hover:underline"
                    >
                      {l.associateName}
                    </Link>
                    {l.associateCode && (
                      <div className="text-muted font-mono text-[12px] whitespace-nowrap">{l.associateCode}</div>
                    )}
                  </Td>
                )}
                {showType && (
                  <Td label="Type">
                    <Badge tone={TYPE_TONE[l.type]}>{COMMISSION_TYPE_LABEL[l.type]}</Badge>
                    {l.review && (
                      <div className="text-alert-ink mt-1 text-[12px]" data-testid="review-flag">
                        Booking cancelled: under review
                      </div>
                    )}
                  </Td>
                )}
                <Td label="Source" className="hidden md:table-cell">
                  {l.bookingId ? (
                    <Link href={`/bookings/${l.bookingId}`} className="text-primary hover:underline">
                      {l.plotLabel ?? "Booking"}
                    </Link>
                  ) : (
                    "Investor payment"
                  )}
                  {l.sourceName && l.type === "leadership" && (
                    <div className="text-muted text-[12px]">Sold by {l.sourceName}</div>
                  )}
                  {!showType && l.review && (
                    <div className="text-alert-ink text-[12px]" data-testid="review-flag">
                      Booking cancelled: under review
                    </div>
                  )}
                </Td>
                {showType && (
                  <Td label="Rate" className="hidden text-right lg:table-cell">
                    {pct(l.pct)}
                  </Td>
                )}
                {showType && (
                  <Td label="Base" className="hidden text-right tabular-nums sm:table-cell">
                    {l.base === null ? "—" : formatRupees(l.base)}
                  </Td>
                )}
                <Td label="Amount" className="text-right font-medium tabular-nums">
                  {formatRupees(l.amount)}
                </Td>
                <Td label="Status">
                  <StatusBadge tone={commissionStatusTone(l.status)}>
                    {COMMISSION_STATUS_LABEL[l.status]}
                  </StatusBadge>
                </Td>
                <Td label="Date" className="whitespace-nowrap">
                  {formatDate(l.createdAt)}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </TableContainer>
    </Card>
  );
}

const money = (n: number) => <span className="text-[20px] whitespace-nowrap tabular-nums">{formatRupees(n)}</span>;
const linesCaption = (n: number) => `${n.toLocaleString("en-IN")} line${n === 1 ? "" : "s"}`;

/** Totals by type for the current filters (all pages). `only` narrows the cards to one type (Incentives). */
export function CommissionTotalsCards({
  totals,
  only,
}: {
  totals: CommissionTotals;
  only?: CommissionType;
}) {
  if (only === "incentive")
    return (
      <div className="mb-4 grid gap-3 sm:grid-cols-2" data-testid="commission-totals">
        <StatCard
          testId="tot-incentive"
          label="Incentive earned"
          value={money(totals.incentive)}
          icon={<Award className="h-5 w-5" />}
          tone="gold"
        />
        <StatCard
          testId="tot-lines"
          label="Eligible plots"
          value={totals.lines.toLocaleString("en-IN")}
          icon={<UserCheck className="h-5 w-5" />}
        />
      </div>
    );
  return (
    <div
      className="mb-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 min-[1600px]:grid-cols-5"
      data-testid="commission-totals"
    >
      <StatCard
        testId="tot-total"
        label="Total"
        value={money(totals.total)}
        caption={linesCaption(totals.lines)}
        icon={<IndianRupee className="h-5 w-5" />}
      />
      <StatCard
        testId="tot-direct"
        label="Direct"
        value={money(totals.direct)}
        icon={<UserCheck className="h-5 w-5" />}
      />
      <StatCard
        testId="tot-leadership"
        label="Leadership"
        value={money(totals.leadership)}
        icon={<Network className="h-5 w-5" />}
        tone="info"
      />
      <StatCard
        testId="tot-incentive"
        label="Incentive"
        value={money(totals.incentive)}
        icon={<Award className="h-5 w-5" />}
        tone="gold"
      />
      <StatCard
        testId="tot-sponsor"
        label="Investor sponsor"
        value={money(totals.sponsor)}
        icon={<HandCoins className="h-5 w-5" />}
        tone="gold"
      />
    </div>
  );
}
