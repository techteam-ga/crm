"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
  ValidatedField,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { ExpenseOption, ExpenseView } from "@/lib/expenses";
import { EXPENSE_DESCRIPTION_MAX, expenseDateError } from "@/lib/form-rules";
import { isValidMoneyText, todayIst } from "@/lib/payments";

/** Edit one expense (P32 "Edit", permission expenses.edit): head, amount, date, description. The project and the recorder never change. */
export function EditExpenseForm({
  expense: e,
  heads,
  previewDone,
}: {
  expense: ExpenseView;
  heads: ExpenseOption[];
  /** fixture screens: nothing is sent, this message is shown instead */
  previewDone?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [headId, setHeadId] = useState(e.expenseHeadId);
  const [amount, setAmount] = useState(String(e.amount));
  const [date, setDate] = useState(e.expenseDate);
  const [description, setDescription] = useState(e.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [done, setDone] = useState<string | null>(null);
  const amountOk = isValidMoneyText(amount.trim()) && Number(amount) > 0;
  const dateErr = expenseDateError(date);
  const ok = amountOk && dateErr === null && !!headId;
  // the current head stays selectable even if it has since been deactivated (keeping it is not a change of head)
  const options = heads.some((h) => h.id === e.expenseHeadId)
    ? heads
    : [{ id: e.expenseHeadId, label: e.headLabel ?? "Current head" }, ...heads];

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      if (previewDone) {
        setDone(previewDone);
        setOpen(false);
      } else {
        await api(`/expenses/${e.id}`, {
          method: "PATCH",
          body: {
            expenseHeadId: headId,
            amount: Number(amount.trim()),
            expenseDate: date,
            description: description.trim() || undefined,
          },
        });
        setOpen(false);
        router.refresh();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <>
        <Button variant="outline" onClick={() => setOpen(true)} data-testid="expense-edit">
          <Pencil className="h-4 w-4" aria-hidden /> Edit
        </Button>
        {done && (
          <p role="status" className="text-success text-[13px]" data-testid="expense-edit-done">
            {done}
          </p>
        )}
      </>
    );
  return (
    <form onSubmit={submit} noValidate className="w-full" data-testid="expense-edit-form">
      <Card className="max-w-3xl space-y-4">
        <CardHeader
          title="Edit expense"
          description="The change is recorded in the audit log with the old and new values."
          className="mb-0"
        />
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Expense head" htmlFor="ex-head" error={fields.expenseHeadId?.[0]}>
          <Select
            id="ex-head"
            value={headId}
            onChange={(ev) => setHeadId(ev.target.value)}
            disabled={busy}
          >
            {options.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label}
              </option>
            ))}
          </Select>
        </Field>
        <ValidatedField
          kind="money"
          id="ex-amount"
          label="Amount (₹)"
          required
          hint="Above 0, at most 2 decimal places. It is never rounded."
          value={amount}
          onChange={setAmount}
          serverError={fields.amount?.[0]}
          disabled={busy}
        />
        <Field
          label="Expense date"
          htmlFor="ex-date"
          hint="Cannot be in the future."
          error={fields.expenseDate?.[0] ?? dateErr ?? undefined}
        >
          <Input
            id="ex-date"
            type="date"
            max={todayIst()}
            value={date}
            onChange={(ev) => setDate(ev.target.value)}
            disabled={busy}
          />
        </Field>
        <Field
          label="Description (optional)"
          htmlFor="ex-desc"
          hint={`Up to ${EXPENSE_DESCRIPTION_MAX} characters.`}
          error={fields.description?.[0]}
        >
          <Textarea
            id="ex-desc"
            value={description}
            maxLength={EXPENSE_DESCRIPTION_MAX}
            onChange={(ev) => setDescription(ev.target.value)}
            disabled={busy}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} disabled={!ok} data-testid="expense-edit-save">
            Save changes
          </Button>
        </div>
      </Card>
    </form>
  );
}
