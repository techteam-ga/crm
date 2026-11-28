import { Eye, Landmark, Plus } from "lucide-react";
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
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import type { ExpenseOption, ExpenseTotal, ExpenseView } from "@/lib/expenses";
import { formatDay, formatRupees } from "@/lib/format";

export type ExpenseFilterValues = {
  project?: string;
  head?: string;
  /** Recorded-on date range (the expense has no separate date field yet). */
  from?: string;
  to?: string;
  status?: "active" | "voided";
  page: number;
};

/**
 * Project Expenses (Table 14 P32): project, expense head, amount. Filters: project and head only. The project total is a DATABASE-derived sum
 * of the rows shown for that project (not stored). No edit / delete / void / approval, and nothing here affects customer money.
 */
export function ExpensesView({
  expenses,
  total,
  pageSize,
  filters,
  projects,
  heads,
  projectTotal,
  canAdd,
  basePath = "/expenses",
}: {
  expenses: ExpenseView[];
  total: number;
  pageSize: number;
  filters: ExpenseFilterValues;
  projects: ExpenseOption[];
  heads: ExpenseOption[];
  /** Total for the selected project (only when a project filter is applied). */
  projectTotal: ExpenseTotal | null;
  canAdd: boolean;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["project", "head", "from", "to", "status"] as const)
      if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(
    filters.project ||
    filters.head ||
    filters.from ||
    filters.to ||
    filters.status
  );
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label={filtered ? "Expenses matching filters" : "Expenses recorded"}
          value={total}
          icon={<Landmark className="h-5 w-5" />}
        />
        {filters.project && (
          <Card>
            <div className="text-muted text-[13px]">Total for this project</div>
            <div className="text-kpi tabular-nums" data-testid="project-total">
              {formatRupees(projectTotal?.totalAmount ?? 0)}
            </div>
            <div className="text-muted text-[12px]">
              Active expenses only (voided are excluded), any head
            </div>
          </Card>
        )}
      </div>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-56">
          <Field label="Project" htmlFor="xf-project">
            <Select id="xf-project" name="project" defaultValue={filters.project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-56">
          <Field label="Expense head" htmlFor="xf-head">
            <Select id="xf-head" name="head" defaultValue={filters.head ?? ""}>
              <option value="">All heads</option>
              {heads.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Expense date from" htmlFor="xf-from">
            <Input id="xf-from" name="from" type="date" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Expense date to" htmlFor="xf-to">
            <Input id="xf-to" name="to" type="date" defaultValue={filters.to} />
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Status" htmlFor="xf-status">
            <Select id="xf-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">Active and voided</option>
              <option value="active">Active</option>
              <option value="voided">Voided</option>
            </Select>
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canAdd && (
          <Link href="/expenses/new" className={buttonVariants() + " sm:ml-auto"}>
            <Plus className="h-4 w-4" aria-hidden /> Add Expense
          </Link>
        )}
      </FilterBar>

      <Card className="p-0">
        {expenses.length === 0 ? (
          <EmptyState
            title={filtered ? "No expenses match these filters" : "No project expenses yet"}
            description={
              filtered
                ? "Try different filters."
                : canAdd
                  ? "Add the first expense for a project."
                  : "Expenses you are allowed to see will appear here."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Project expenses</caption>
              <THead>
                <tr>
                  <Th>Project</Th>
                  <Th>Expense head</Th>
                  <Th className="hidden md:table-cell">Date</Th>
                  <Th className="hidden lg:table-cell">Description</Th>
                  <Th className="text-right">Amount</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {expenses.map((e) => (
                  <Tr key={e.id}>
                    <Td>
                      <div className="[overflow-wrap:anywhere]">
                        {e.projectName ?? <span className="text-muted">Not visible</span>}
                      </div>
                    </Td>
                    <Td label="Expense head" className="[overflow-wrap:anywhere]">
                      {e.headLabel ?? "—"}
                      {!e.headActive && (
                        <span className="text-muted ml-1 text-[12px]">(inactive head)</span>
                      )}
                    </Td>
                    <Td label="Date" className="hidden sm:whitespace-nowrap md:table-cell">
                      {formatDay(e.expenseDate)}
                    </Td>
                    <Td label="Description" wide className="hidden max-w-xs truncate lg:table-cell">
                      {e.description ?? "—"}
                    </Td>
                    <Td
                      label="Amount"
                      className={`text-right font-medium whitespace-nowrap tabular-nums ${e.status === "voided" ? "text-muted line-through" : ""}`}
                    >
                      {formatRupees(e.amount)}
                      {e.status === "voided" && (
                        <div className="no-underline">
                          <StatusBadge tone="cancelled">Voided</StatusBadge>
                        </div>
                      )}
                    </Td>
                    <Td className="text-right">
                      <Link
                        href={`/expenses/${e.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only md:not-sr-only">View</span>
                        <span className="sr-only"> expense of {formatRupees(e.amount)}</span>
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
        noun="expense"
        href={link}
      />
    </>
  );
}
