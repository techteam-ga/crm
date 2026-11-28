import Link from "next/link";
import { Alert, buttonVariants, Card, CardHeader, DetailItem, StatusBadge } from "@/components/ui";
import { ReasonAction } from "@/components/features/shared/reason-action";
import type { ExpenseOption, ExpenseView } from "@/lib/expenses";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import { EditExpenseForm } from "./edit-expense-form";

/**
 * One project expense (P32). Edit needs expenses.edit, Void needs expenses.delete (soft, reason required, final; never a hard delete). The buttons are
 * a convenience: the API and the database re-check everything. `preview` = fixture screens (nothing is sent).
 */
export function ExpenseDetail({
  expense: e,
  heads = [],
  canEdit = false,
  canVoid = false,
  preview = false,
}: {
  expense: ExpenseView;
  heads?: ExpenseOption[];
  canEdit?: boolean;
  canVoid?: boolean;
  preview?: boolean;
}) {
  const voided = e.status === "voided";
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-muted text-[13px]">Expense amount</div>
          <div className={`text-kpi tabular-nums ${voided ? "text-muted line-through" : ""}`}>
            {formatRupees(e.amount)}
          </div>
        </div>
        <StatusBadge tone={voided ? "cancelled" : "primary"}>{voided ? "Voided" : "Recorded"}</StatusBadge>
      </Card>
      {voided && (
        <Alert tone="warning">
          <strong>This expense was voided</strong> on {e.voidedAt ? formatDate(e.voidedAt) : "—"} and is
          not counted in project totals. Reason: {e.voidReason}
        </Alert>
      )}
      <Card>
        <CardHeader title="Expense" />
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <DetailItem label="Project">{e.projectName ?? "—"}</DetailItem>
          <DetailItem label="Expense head">
            {e.headLabel ?? "—"}
            {!e.headActive && (
              <span className="text-muted ml-1 text-[12px]">(this head is now inactive)</span>
            )}
          </DetailItem>
          <DetailItem label="Expense date">{formatDay(e.expenseDate)}</DetailItem>
          <DetailItem label="Description">{e.description ?? "—"}</DetailItem>
          <DetailItem label="Recorded on">{formatDate(e.createdAt)}</DetailItem>
          <DetailItem label="Recorded by">{e.createdByName ?? "—"}</DetailItem>
        </dl>
      </Card>
      <div className="flex flex-wrap items-start gap-2">
        {!voided && canEdit && (
          <EditExpenseForm
            expense={e}
            heads={heads}
            previewDone={preview ? "Preview: the edit would be saved." : undefined}
          />
        )}
        {!voided && canVoid && (
          <ReasonAction
            label="Void expense"
            title="Void this expense?"
            endpoint={`/expenses/${e.id}/void`}
            confirmLabel="Void expense"
            testId="expense-void"
            previewDone={preview ? "Preview: the expense would be voided." : undefined}
          >
            Voiding is permanent: the expense stays on record (never deleted), is marked void and is
            excluded from project totals.
          </ReasonAction>
        )}
        <Link href="/expenses" className={buttonVariants({ variant: "outline" })}>
          Back to Project Expenses
        </Link>
      </div>
    </div>
  );
}
