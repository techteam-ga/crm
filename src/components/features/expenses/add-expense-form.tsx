"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Select,
  Textarea,
  ValidatedField,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { ExpenseOption } from "@/lib/expenses";
import { EXPENSE_DESCRIPTION_MAX, expenseDateError } from "@/lib/form-rules";
import { isValidMoneyText, todayIst } from "@/lib/payments";

/**
 * Add Expense (P32). Project, expense head, amount, date and description (the date / description are Phase 2 additions). Every submission carries a request key: the SAME details reuse one key
 * (a double-click / retry can never create a second expense); a changed detail starts a new request. No date, description, status or approval.
 */
export function AddExpenseForm({
  projects,
  heads,
}: {
  projects: ExpenseOption[];
  heads: ExpenseOption[];
}) {
  const router = useRouter();
  const [projectId, setProjectId] = useState("");
  const [headId, setHeadId] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayIst());
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);
  const configured = heads.length > 0;
  const amountOk = isValidMoneyText(amount.trim()) && Number(amount) > 0;
  const dateErr = expenseDateError(expenseDate);
  const ready = configured && !!projectId && !!headId && amountOk && dateErr === null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const fingerprint = JSON.stringify([
      projectId,
      headId,
      amount.trim(),
      expenseDate,
      description.trim(),
    ]);
    if (!sent.current || sent.current.fingerprint !== fingerprint)
      sent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const r = await api<{ id: string; replayed: boolean }>("/expenses", {
        body: {
          projectId,
          expenseHeadId: headId,
          amount: Number(amount.trim()),
          idempotencyKey: sent.current.key,
          expenseDate,
          description: description.trim() || undefined,
        },
      });
      router.push(`/expenses/${r.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else
        setError(
          "Could not reach the server. It is safe to try again: the same details will not be recorded twice.",
        );
      setBusy(false);
    }
  }

  if (projects.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No projects"
          description="Expenses are recorded against a project. Add a project first."
        />
      </Card>
    );

  return (
    <form onSubmit={submit} noValidate>
      <Card className="max-w-3xl space-y-4">
        <CardHeader
          title="Expense details"
          description="Project, expense head, amount, date and description."
          className="mb-0"
        />
        {!configured && (
          <Alert tone="warning">
            <strong>No expense heads are configured yet.</strong> Adding an expense is disabled
            until an administrator adds the heads under Masters.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Project" htmlFor="ax-project" error={fields.projectId?.[0]}>
          <Select
            id="ax-project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            disabled={busy}
          >
            <option value="">Select a project…</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Expense head" htmlFor="ax-head" error={fields.expenseHeadId?.[0]}>
          <Select
            id="ax-head"
            value={headId}
            onChange={(e) => setHeadId(e.target.value)}
            disabled={!configured || busy}
          >
            <option value="">{configured ? "Select a head…" : "None configured"}</option>
            {heads.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label}
              </option>
            ))}
          </Select>
        </Field>
        <ValidatedField
          kind="money"
          id="ax-amount"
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
          htmlFor="ax-date"
          hint="Defaults to today; cannot be in the future."
          error={fields.expenseDate?.[0] ?? dateErr ?? undefined}
        >
          <Input
            id="ax-date"
            type="date"
            max={todayIst()}
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            disabled={busy}
          />
        </Field>
        <Field
          label="Description (optional)"
          htmlFor="ax-desc"
          hint={`Up to ${EXPENSE_DESCRIPTION_MAX} characters.`}
          error={fields.description?.[0]}
        >
          <Textarea
            id="ax-desc"
            value={description}
            maxLength={EXPENSE_DESCRIPTION_MAX}
            onChange={(e) => setDescription(e.target.value)}
            disabled={busy}
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" loading={busy} disabled={!ready}>
            Save Expense
          </Button>
        </div>
      </Card>
    </form>
  );
}
