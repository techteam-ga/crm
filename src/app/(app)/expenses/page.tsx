import type { Metadata } from "next";
import { ExpensesView } from "@/components/features/expenses/expenses-view";
import { PageHeader } from "@/components/ui";
import { EXPENSE_PANELS } from "@/lib/expenses";
import { can } from "@/lib/permissions";
import { expenseListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { expenseTotals, listExpenseHeadFilter, listExpenses } from "@/server/services/expenses";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Project Expenses" };

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const session = await requirePageSession({ module: "expenses", panels: EXPENSE_PANELS });
  const parsed = expenseListQuerySchema.safeParse(
    queryParams(await searchParams, ["project", "head", "from", "to", "status", "page"]),
  );
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [result, projects, heads, totals] = await Promise.all([
    listExpenses(session.db, filters),
    listProjects(session.db).catch(() => []),
    listExpenseHeadFilter(session.db).catch(() => []),
    filters.project ? expenseTotals(session.db, filters.project) : Promise.resolve([]),
  ]);
  return (
    <div>
      <PageHeader
        title="Project Expenses"
        description="Expenses recorded per project: project, expense head and amount."
      />
      <ExpensesView
        expenses={result.expenses}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, label: p.name }))}
        heads={heads}
        projectTotal={totals[0] ?? null}
        canAdd={can(session.access, "expenses", "add")}
      />
    </div>
  );
}
