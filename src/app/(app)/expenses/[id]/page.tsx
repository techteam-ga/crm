import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ExpenseDetail } from "@/components/features/expenses/expense-detail";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { EXPENSE_PANELS } from "@/lib/expenses";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import { getExpense, listExpenseHeadOptions } from "@/server/services/expenses";

export const metadata: Metadata = { title: "Expense" };

export default async function ExpensePage({ params }: PageProps<"/expenses/[id]">) {
  const session = await requirePageSession({ module: "expenses", panels: EXPENSE_PANELS });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const expense = await getExpense(session.db, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const canEdit = can(session.access, "expenses", "edit");
  const heads = canEdit ? await listExpenseHeadOptions(session.db).catch(() => []) : [];
  return (
    <div>
      <PageHeader
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Project Expenses", href: "/expenses" }, { label: "Expense" }]}
          />
        }
        title="Expense"
        description="Recorded project expense"
      />
      <ExpenseDetail
        expense={expense}
        heads={heads}
        canEdit={canEdit}
        canVoid={can(session.access, "expenses", "delete")}
      />
    </div>
  );
}
