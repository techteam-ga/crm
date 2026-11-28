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
import type { RankRef } from "@/lib/associates";
import { formatInt, formatRupees } from "@/lib/format";
import type { SalesReport } from "@/lib/sales-team";

type Filters = {
  view: SalesReport["view"];
  from?: string;
  to?: string;
  project?: string;
  rank?: string;
  page?: number;
};

const VIEWS: { key: SalesReport["view"]; label: string }[] = [
  { key: "individual", label: "By individual" },
  { key: "team", label: "By team" },
  { key: "rank", label: "By rank" },
  { key: "project", label: "By project" },
];

/** Sales Tracking (FR-SLS-001). Server-rendered; the filters are a plain GET form so every view is a shareable URL. */
export function SalesView({
  report,
  filters,
  projects,
  ranks,
}: {
  report: SalesReport;
  filters: Filters;
  projects: { id: string; name: string }[];
  ranks: RankRef[];
}) {
  const params = (over: Partial<Filters> & { format?: string }) => {
    const p = new URLSearchParams();
    const m = { ...filters, page: undefined, ...over };
    for (const [k, v] of Object.entries(m)) if (v) p.set(k, String(v));
    return p.toString();
  };
  const qs = (over: Partial<Filters>) => `/sales?${params(over)}`;
  // CSV comes from the API route (same permission + RLS scope as the page), never from the page itself.
  const csvHref = `/api/v1/sales?${params({ format: "csv" })}`;
  return (
    <>
      <LinkTabs
        label="Sales views"
        tabs={VIEWS.map((v) => ({
          href: qs({ view: v.key }),
          label: v.label,
          active: filters.view === v.key,
        }))}
      />
      <FilterBar method="get" action="/sales">
        <input type="hidden" name="view" value={filters.view} />
        <div className="w-full sm:w-40">
          <Field label="From" htmlFor="sl-from">
            <Input
              id="sl-from"
              type="date"
              name="from"
              max={filters.to}
              defaultValue={filters.from}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="To" htmlFor="sl-to">
            <Input id="sl-to" type="date" name="to" min={filters.from} defaultValue={filters.to} />
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="sl-project">
            <Select id="sl-project" name="project" defaultValue={filters.project ?? ""}>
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
          <Field label="Rank" htmlFor="sl-rank">
            <Select id="sl-rank" name="rank" defaultValue={filters.rank ?? ""}>
              <option value="">All ranks</option>
              {ranks.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link
            href={`/sales?view=${filters.view}`}
            className={buttonVariants({ variant: "outline" })}
          >
            Reset
          </Link>
          <a
            href={csvHref}
            className={buttonVariants({ variant: "outline" })}
            data-testid="sales-export-csv"
            download
          >
            Export CSV
          </a>
        </FilterActions>
      </FilterBar>

      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <StatCard
          testId="sales-count"
          label="Sales"
          value={formatInt(report.totalCount)}
          icon={<span>#</span>}
        />
        <StatCard
          testId="sales-value"
          label="Sales value"
          value={formatRupees(report.totalValue)}
          icon={<span>₹</span>}
          tone="gold"
        />
      </div>

      <Card className="p-0">
        {report.rows.length === 0 ? (
          <EmptyState
            title="No sales in this view"
            description="Try a wider date range or remove a filter."
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Sales</caption>
              <THead>
                <tr>
                  <Th>
                    {filters.view === "rank"
                      ? "Rank"
                      : filters.view === "project"
                        ? "Project"
                        : "Associate"}
                  </Th>
                  <Th className="hidden sm:table-cell">Detail</Th>
                  <Th className="text-right">Sales</Th>
                  <Th className="text-right">Value</Th>
                </tr>
              </THead>
              <TBody>
                {report.rows.map((r) => (
                  <Tr key={r.key} data-testid="sales-row">
                    <Td className="font-medium [overflow-wrap:anywhere]">{r.label}</Td>
                    <Td label="Detail" className="text-muted hidden sm:table-cell">
                      {r.sub ?? "—"}
                    </Td>
                    <Td label="Sales" className="text-right tabular-nums">
                      {formatInt(r.count)}
                    </Td>
                    <Td label="Value" className="text-right tabular-nums">
                      {formatRupees(r.value)}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      {report.total !== undefined && report.pageSize ? (
        <Pagination
          className="mt-4"
          total={report.total}
          page={report.page ?? 1}
          pages={Math.max(1, Math.ceil(report.total / report.pageSize))}
          pageSize={report.pageSize}
          noun="row"
          href={(page) => qs({ page })}
        />
      ) : null}
    </>
  );
}
