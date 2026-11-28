import { Eye, FilePlus2, FileText } from "lucide-react";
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
import { formatDay, formatRupees } from "@/lib/format";
import type { ReceiptView } from "@/lib/receipts";

export type ReceiptFilterValues = {
  q?: string;
  project?: string;
  from?: string;
  to?: string;
  page: number;
};

/**
 * Receipt List (Table 14 P20, BRD 10.3). Shows the receipt linkage fields from the immutable snapshot: Project, Plot, Customer, Associate (blank when
 * none was recorded), Payment Type, Amount, Mode, Txn Ref, Receipt No, Date, Collected By. Receipts are issued with payments; "Generate Receipt" opens
 * the worklist of payments that have no receipt yet (recorded before receipts existed).
 */
export function ReceiptsView({
  receipts,
  total,
  pageSize,
  filters,
  projects = [],
  canGenerate = false,
  generateHref = "/receipts/generate",
  basePath = "/receipts",
}: {
  receipts: ReceiptView[];
  total: number;
  pageSize: number;
  filters: ReceiptFilterValues;
  projects?: { id: string; name: string }[];
  canGenerate?: boolean;
  generateHref?: string;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["q", "project", "from", "to"] as const) if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(filters.q || filters.project || filters.from || filters.to);
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label={filtered ? "Receipts matching filters" : "Receipts issued"}
          value={total}
          icon={<FileText className="h-5 w-5" />}
        />
      </div>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-64">
          <Field label="Search" htmlFor="rf-q">
            <Input
              id="rf-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Receipt no. or customer"
            />
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="rf-project">
            <Select id="rf-project" name="project" defaultValue={filters.project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Paid from" htmlFor="rf-from">
            <DateRangeInput id="rf-from" edge="from" pairId="rf-to" name="from" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Paid to" htmlFor="rf-to">
            <DateRangeInput id="rf-to" edge="to" pairId="rf-from" name="to" defaultValue={filters.to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canGenerate && (
          <Link href={generateHref} className={buttonVariants() + " sm:ml-auto"}>
            <FilePlus2 className="h-4 w-4" aria-hidden /> Generate Receipt
          </Link>
        )}
      </FilterBar>
      <Card className="p-0">
        {receipts.length === 0 ? (
          <EmptyState
            title={filtered ? "No receipts match these filters" : "No receipts yet"}
            description={
              filtered
                ? "Try different filters."
                : "A receipt is issued with every payment that is recorded."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Receipts</caption>
              <THead>
                <tr>
                  <Th>Receipt no.</Th>
                  <Th className="hidden sm:table-cell">Date</Th>
                  <Th className="hidden md:table-cell">Customer</Th>
                  <Th className="hidden lg:table-cell">Project</Th>
                  <Th className="hidden lg:table-cell">Plot</Th>
                  <Th className="hidden 2xl:table-cell">Associate</Th>
                  <Th className="hidden xl:table-cell">Type</Th>
                  <Th className="hidden xl:table-cell">Mode</Th>
                  <Th className="hidden 2xl:table-cell">Txn ref</Th>
                  <Th className="hidden 2xl:table-cell">Collected by</Th>
                  <Th className="text-right">Amount</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {receipts.map((r) => (
                  <Tr key={r.id}>
                    <Td className="font-medium [overflow-wrap:anywhere]">
                      <Link href={`/receipts/${r.id}`} className="text-primary hover:underline">
                        {r.receiptNo}
                      </Link>
                      {r.reversed && (
                        <span className="bg-plot-cancelled/15 text-alert-ink ml-2 rounded-full px-2 py-0.5 text-[11px] font-medium">
                          Reversed
                        </span>
                      )}
                    </Td>
                    <Td label="Date" className="hidden whitespace-nowrap sm:table-cell">
                      {formatDay(r.snapshot.payment_date)}
                    </Td>
                    <Td label="Customer" className="hidden md:table-cell">
                      {r.snapshot.customer ?? "—"}
                    </Td>
                    <Td label="Project" className="hidden lg:table-cell">
                      {r.snapshot.project ?? "—"}
                    </Td>
                    <Td label="Plot" className="hidden lg:table-cell">
                      {r.snapshot.plot_no ?? "—"}
                    </Td>
                    <Td label="Associate" className="hidden 2xl:table-cell">
                      {r.snapshot.associate ?? ""}
                    </Td>
                    <Td label="Type" className="hidden xl:table-cell">
                      {r.snapshot.payment_type ?? "—"}
                    </Td>
                    <Td label="Mode" className="hidden xl:table-cell">
                      {r.snapshot.payment_mode ?? "—"}
                    </Td>
                    <Td label="Txn ref" className="hidden [overflow-wrap:anywhere] 2xl:table-cell">
                      {r.snapshot.txn_ref ?? "—"}
                    </Td>
                    <Td label="Collected by" className="hidden 2xl:table-cell">
                      {r.snapshot.collected_by ?? "—"}
                    </Td>
                    <Td
                      label="Amount"
                      className="text-right font-medium whitespace-nowrap tabular-nums"
                    >
                      {formatRupees(r.amount)}
                    </Td>
                    <Td className="text-right">
                      <Link
                        href={`/receipts/${r.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only md:not-sr-only">View</span>
                        <span className="sr-only"> receipt {r.receiptNo}</span>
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
        page={filters.page}
        pages={pages}
        pageSize={pageSize}
        noun="receipt"
        href={link}
      />
    </>
  );
}
