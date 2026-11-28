import { Hash, Sigma } from "lucide-react";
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
import { ExportButtons } from "@/components/features/shared/export-buttons";
import { formatInt, formatRupees } from "@/lib/format";
import { PAYOUT_STATUS_LABEL } from "@/lib/sales-team";
import {
  OUTSTANDING_STATUSES,
  OUTSTANDING_STATUS_LABEL,
  REPORTS,
  type ReportCell,
  type ReportDef,
  type ReportFilters,
  type ReportPage,
} from "@/lib/reports";

/** Report tabs: only the reports the viewer may see (permission based). */
export function ReportTabs({
  reports,
  active,
  basePath = "/reports",
  separator = "/",
}: {
  reports: ReportDef[];
  active: string;
  basePath?: string;
  /** between the base path and the report key ("-" in the fixture previews, whose screens are named fin-report-<type>) */
  separator?: string;
}) {
  return (
    <LinkTabs
      label="Reports"
      tabs={reports.map((r) => ({
        href: `${basePath}${separator}${r.key}`,
        label: r.label,
        active: r.key === active,
      }))}
    />
  );
}

const cell = (c: ReportCell, kind?: "text" | "money" | "int") =>
  c === null || c === undefined || c === ""
    ? "—"
    : kind === "money"
      ? formatRupees(Number(c))
      : kind === "int"
        ? formatInt(Number(c))
        : String(c);

/**
 * One report (FR-RPT-001, 002): filter form (only the filters this report declares), totals, the table with pagination and Excel / PDF export.
 * Generic over the report columns so every report renders through the same, tested path. Fixture previews pass basePath / exportEndpoint.
 */
export function ReportsView({
  report,
  filters,
  projects = [],
  basePath,
  exportEndpoint,
}: {
  report: ReportPage;
  filters: ReportFilters & { page: number };
  projects?: { id: string; name: string }[];
  /** the page URL of this report (filters + page are appended) */
  basePath: string;
  /** API path without /api/v1 and without "/export", e.g. "/reports/collection" */
  exportEndpoint: string;
}) {
  const def = REPORTS[report.type];
  const has = (k: string) => (def.filters as readonly string[]).includes(k);
  const active: Record<string, string | undefined> = {};
  for (const k of def.filters)
    active[k] = (filters as unknown as Record<string, string | undefined>)[k];
  const filtered = Object.values(active).some(Boolean);
  const pages = Math.max(1, Math.ceil(report.total / report.pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(active)) if (v) p.set(k, v);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const statuses: [string, string][] =
    report.type === "payout"
      ? Object.entries(PAYOUT_STATUS_LABEL)
      : OUTSTANDING_STATUSES.map((s) => [s, OUTSTANDING_STATUS_LABEL[s]]);
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="report-summary">
        <StatCard
          label={filtered ? "Rows matching filters" : "Rows"}
          value={formatInt(report.total)}
          testId="report-count"
          icon={<Hash className="h-5 w-5" />}
        />
        {report.summary.slice(0, 7).map(([label, value]) => (
          <StatCard
            key={label}
            label={label}
            value={value.replace(/^INR\s/, "₹")}
            tone="info"
            icon={<Sigma className="h-5 w-5" />}
          />
        ))}
      </div>
      <FilterBar method="get" action={basePath}>
        {has("project") && (
          <div className="w-full sm:w-48">
            <Field label="Project" htmlFor="rpt-project">
              <Select id="rpt-project" name="project" defaultValue={filters.project ?? ""}>
                <option value="">All projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {has("q") && (
          <div className="w-full sm:w-52">
            <Field label={report.type === "payout" ? "Associate" : "Customer"} htmlFor="rpt-q">
              <Input
                id="rpt-q"
                name="q"
                maxLength={60}
                defaultValue={filters.q}
                placeholder={report.type === "payout" ? "Associate name" : "Customer name"}
              />
            </Field>
          </div>
        )}
        {has("status") && (
          <div className="w-full sm:w-52">
            <Field label="Status" htmlFor="rpt-status">
              <Select id="rpt-status" name="status" defaultValue={filters.status ?? ""}>
                <option value="">All</option>
                {statuses.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {has("from") && (
          <div className="w-full sm:w-40">
            <Field label="From" htmlFor="rpt-from">
              <DateRangeInput
                id="rpt-from"
                edge="from"
                pairId="rpt-to"
                name="from"
                defaultValue={filters.from}
              />
            </Field>
          </div>
        )}
        {has("to") && (
          <div className="w-full sm:w-40">
            <Field label="To" htmlFor="rpt-to">
              <DateRangeInput
                id="rpt-to"
                edge="to"
                pairId="rpt-from"
                name="to"
                defaultValue={filters.to}
              />
            </Field>
          </div>
        )}
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
      </FilterBar>
      <div className="mb-3 flex justify-end">
        <ExportButtons endpoint={exportEndpoint} params={active} />
      </div>
      {report.note && (
        <p className="text-muted mb-3 text-[13px]" data-testid="report-note">
          {report.note}
        </p>
      )}
      <Card className="p-0">
        {report.rows.length === 0 ? (
          <EmptyState
            title={filtered ? "No rows match these filters" : "Nothing to report yet"}
            description={
              filtered ? "Try different filters." : "Rows appear here as data is recorded."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">{report.title}</caption>
              <THead>
                <tr>
                  {report.columns.map((c, i) => (
                    <Th
                      key={c.header}
                      className={
                        c.kind === "money" || c.kind === "int"
                          ? "text-right"
                          : i > 3
                            ? "hidden md:table-cell"
                            : undefined
                      }
                    >
                      {c.header}
                    </Th>
                  ))}
                </tr>
              </THead>
              <TBody>
                {report.rows.map((r, ri) => (
                  <Tr key={ri}>
                    {r.map((c, i) => {
                      const col = report.columns[i];
                      const num = col.kind === "money" || col.kind === "int";
                      return (
                        <Td
                          key={i}
                          label={col.header}
                          className={
                            num
                              ? "text-right whitespace-nowrap tabular-nums"
                              : i > 3
                                ? "hidden md:table-cell"
                                : "[overflow-wrap:anywhere]"
                          }
                        >
                          {cell(c, col.kind)}
                        </Td>
                      );
                    })}
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      <Pagination
        className="mt-4"
        total={report.total}
        page={report.page}
        pages={pages}
        pageSize={report.pageSize}
        noun="row"
        href={link}
      />
    </>
  );
}
