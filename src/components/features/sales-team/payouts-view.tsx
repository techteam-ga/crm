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
  SearchInput,
  Select,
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
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import { PAYOUT_STATUS_LABEL, type PayoutItem, type PayoutStatus } from "@/lib/sales-team";
import { payoutTone } from "./payout-tone";

export { payoutTone };

export type PayoutFilterValues = {
  q?: string;
  status?: PayoutStatus;
  from?: string;
  to?: string;
  page: number;
};
const KEYS = ["q", "status", "from", "to"] as const;

/** Payout Requests / Status (P31): payouts by stage, one inline filter row, pagination. Server-rendered from a GET form. */
export function PayoutsView({
  payouts,
  total,
  pageSize,
  filters,
  showAssociate,
}: {
  payouts: PayoutItem[];
  total: number;
  pageSize: number;
  filters: PayoutFilterValues;
  /** false when the viewer can see only their own payouts */
  showAssociate: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = KEYS.some((k) => !!filters[k]);
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const k of KEYS) if (filters[k]) q.set(k, String(filters[k]));
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `/payouts?${s}` : "/payouts";
  };
  return (
    <>
      <FilterBar method="get" action="/payouts" role="search" aria-label="Filter payouts">
        {showAssociate && (
          <div className="w-full sm:w-60">
            <Field label="Associate" htmlFor="po-q">
              <SearchInput
                id="po-q"
                name="q"
                maxLength={60}
                defaultValue={filters.q}
                placeholder="Name or code"
              />
            </Field>
          </div>
        )}
        <div className="w-full sm:w-44">
          <Field label="Stage" htmlFor="po-status">
            <Select id="po-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">All stages</option>
              {Object.entries(PAYOUT_STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Generated from" htmlFor="po-from">
            <DateRangeInput id="po-from" edge="from" pairId="po-to" name="from" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="To" htmlFor="po-to">
            <DateRangeInput id="po-to" edge="to" pairId="po-from" name="to" defaultValue={filters.to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          {filtered && (
            <Link href="/payouts" className={buttonVariants({ variant: "outline" })}>
              Reset
            </Link>
          )}
        </FilterActions>
      </FilterBar>
      <Card className="p-0">
        {payouts.length === 0 ? (
          <EmptyState
            title={filtered ? "No payouts match these filters" : "No payouts yet"}
            description={
              filtered
                ? "Change or reset the filters."
                : "Payouts are created from unpaid commission by Generate payouts."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Payouts</caption>
              <THead>
                <tr>
                  <Th>Payout</Th>
                  {showAssociate && <Th>Associate</Th>}
                  <Th className="hidden text-right md:table-cell">Lines</Th>
                  <Th className="text-right">Amount</Th>
                  <Th>Stage</Th>
                  <Th>Generated</Th>
                </tr>
              </THead>
              <TBody>
                {payouts.map((p) => (
                  <Tr key={p.id} data-testid="payout-row">
                    <Td cardTitle>
                      <Link
                        href={`/payouts/${p.id}`}
                        className="text-primary font-medium hover:underline"
                        aria-label={`Open payout ${p.payoutNo}`}
                      >
                        #{p.payoutNo}
                      </Link>
                    </Td>
                    {showAssociate && (
                      <Td label="Associate">
                        {p.associateName}
                        {p.associateCode && (
                          <div className="text-muted font-mono text-[12px] whitespace-nowrap">{p.associateCode}</div>
                        )}
                      </Td>
                    )}
                    <Td label="Lines" className="hidden text-right md:table-cell">
                      {p.lineCount}
                    </Td>
                    <Td label="Amount" className="text-right font-medium tabular-nums">
                      {formatRupees(p.totalAmount)}
                    </Td>
                    <Td label="Stage">
                      <StatusBadge tone={payoutTone(p.status)}>{PAYOUT_STATUS_LABEL[p.status]}</StatusBadge>
                      {p.paidOn && (
                        <div className="text-muted mt-1 text-[12px]">Paid {formatDay(p.paidOn)}</div>
                      )}
                    </Td>
                    <Td label="Generated" className="whitespace-nowrap">
                      {formatDate(p.generatedAt)}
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
        noun="payout"
        href={href}
      />
    </>
  );
}
