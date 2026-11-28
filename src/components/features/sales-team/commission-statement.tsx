import Link from "next/link";
import {
  Button,
  buttonVariants,
  Field,
  FilterActions,
  FilterBar,
  Pagination,
  SearchInput,
  Select,
} from "@/components/ui";
import { DateRangeInput } from "@/components/ui/date-range-input";
import {
  COMMISSION_STATUS_LABEL,
  COMMISSION_TYPE_LABEL,
  type CommissionLine,
  type CommissionTotals,
  type CommissionType,
} from "@/lib/sales-team";
import { CommissionTable, CommissionTotalsCards } from "./commission-table";

export type StatementFilters = {
  q?: string;
  type?: CommissionType;
  status?: keyof typeof COMMISSION_STATUS_LABEL;
  from?: string;
  to?: string;
  page: number;
};
const FILTER_KEYS = ["q", "type", "status", "from", "to"] as const;

/**
 * Commission Statement (P29) and Incentives (P30) list: totals for the current filters, one inline filter row (search, type, status, date range),
 * the lines and pagination. Server-rendered from a plain GET form: one request per filter change, no client fetches.
 */
export function CommissionStatement({
  basePath,
  lines,
  total,
  pageSize,
  totals,
  filters,
  fixedType,
  showEarner,
  emptyTitle,
  emptyDescription,
}: {
  basePath: string;
  lines: CommissionLine[];
  total: number;
  pageSize: number;
  totals: CommissionTotals;
  filters: StatementFilters;
  /** the list holds one type only (Incentives): no type filter / column */
  fixedType?: CommissionType;
  /** false when the viewer can see only their own lines */
  showEarner: boolean;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = FILTER_KEYS.some((k) => !(k === "type" && fixedType) && !!filters[k]);
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      if (k === "type" && fixedType) continue;
      const v = filters[k];
      if (v) q.set(k, String(v));
    }
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const id = (k: string) => `${fixedType ? "in" : "cm"}-${k}`;
  return (
    <>
      <CommissionTotalsCards totals={totals} only={fixedType} />
      <FilterBar method="get" action={basePath} role="search" aria-label="Filter commission">
        {showEarner && (
          <div className="w-full sm:w-60">
            <Field label="Associate" htmlFor={id("q")}>
              <SearchInput
                id={id("q")}
                name="q"
                maxLength={60}
                defaultValue={filters.q}
                placeholder="Name or code"
              />
            </Field>
          </div>
        )}
        {!fixedType && (
          <div className="w-full sm:w-44">
            <Field label="Type" htmlFor={id("type")}>
              <Select id={id("type")} name="type" defaultValue={filters.type ?? ""}>
                <option value="">All types</option>
                {Object.entries(COMMISSION_TYPE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <div className="w-full sm:w-40">
          <Field label="Status" htmlFor={id("status")}>
            <Select id={id("status")} name="status" defaultValue={filters.status ?? ""}>
              <option value="">All statuses</option>
              {Object.entries(COMMISSION_STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="From" htmlFor={id("from")}>
            <DateRangeInput
              id={id("from")}
              edge="from"
              pairId={id("to")}
              name="from"
              defaultValue={filters.from}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="To" htmlFor={id("to")}>
            <DateRangeInput
              id={id("to")}
              edge="to"
              pairId={id("from")}
              name="to"
              defaultValue={filters.to}
            />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          {filtered && (
            <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
              Reset
            </Link>
          )}
        </FilterActions>
      </FilterBar>
      <CommissionTable
        lines={lines}
        showEarner={showEarner}
        showType={!fixedType}
        emptyTitle={filtered ? "No lines match these filters" : emptyTitle}
        emptyDescription={filtered ? "Change or reset the filters." : emptyDescription}
      />
      <Pagination
        className="mt-4"
        total={total}
        page={filters.page}
        pages={pages}
        pageSize={pageSize}
        noun="line"
        href={href}
      />
    </>
  );
}
