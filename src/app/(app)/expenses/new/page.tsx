import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AddExpenseForm } from "@/components/features/expenses/add-expense-form";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { EXPENSE_PANELS } from "@/lib/expenses";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { listExpenseHeadOptions } from "@/server/services/expenses";
import { listProjects } from "@/server/services/projects";

export const metadata: Metadata = { title: "Add expense" };

export default async function AddExpensePage() {
  const session = await requirePageSession({ module: "expenses", panels: EXPENSE_PANELS });
  if (!can(session.access, "expenses", "add")) redirect("/expenses");
  const [projects, heads] = await Promise.all([
    listProjects(session.db).catch(() => []),
    listExpenseHeadOptions(session.db),
  ]);
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Project Expenses", href: "/expenses" }, { label: "Add expense" }]}
          />
        }
        title="Add expense"
        description="Record an expense against a project."
      />
      <AddExpenseForm projects={projects.map((p) => ({ id: p.id, label: p.name }))} heads={heads} />
    </div>
  );
}
