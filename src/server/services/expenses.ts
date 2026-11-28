import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseOption, ExpenseTotal, ExpenseView } from "@/lib/expenses";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const EXPENSE_PAGE_SIZE = 25;

const COLS =
  "id, project_id, expense_head_id, amount, created_at, effective_date, description, status, voided_at, void_reason, projects(name), head:master_items(label, is_active), creator:users!project_expenses_created_by_fkey(full_name)";

type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
type Row = {
  id: string;
  project_id: string;
  expense_head_id: string;
  amount: number;
  created_at: string;
  effective_date: string;
  description: string | null;
  status: string;
  voided_at: string | null;
  void_reason: string | null;
  projects?: One<{ name: string }>;
  head?: One<{ label: string; is_active: boolean }>;
  creator?: One<{ full_name: string }>;
};
export const toExpenseDto = (r: Row): ExpenseView => ({
  id: r.id,
  projectId: r.project_id,
  projectName: one(r.projects)?.name ?? null,
  expenseHeadId: r.expense_head_id,
  headLabel: one(r.head)?.label ?? null,
  headActive: one(r.head)?.is_active ?? false,
  amount: r.amount,
  createdAt: r.created_at,
  createdByName: one(r.creator)?.full_name ?? null,
  expenseDate: r.effective_date,
  description: r.description,
  status: r.status === "voided" ? "voided" : "active",
  voidedAt: r.voided_at,
  voidReason: r.void_reason,
});

/** Project Expenses list (P32): only the filters the SRS fields naturally support (project, expense head). Newest first. */
export async function listExpenses(
  db: Db,
  f: {
    project?: string;
    head?: string;
    from?: string;
    to?: string;
    status?: "active" | "voided";
    page: number;
    pageSize?: number;
  },
) {
  const size = f.pageSize ?? EXPENSE_PAGE_SIZE;
  let q = db.from("project_expenses").select(COLS, { count: "exact" });
  if (f.project) q = q.eq("project_id", f.project);
  if (f.head) q = q.eq("expense_head_id", f.head);
  if (f.from) q = q.gte("effective_date", f.from);
  if (f.to) q = q.lte("effective_date", f.to);
  if (f.status) q = q.eq("status", f.status);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q
    .order("effective_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  return {
    expenses: ((data ?? []) as unknown as Row[]).map(toExpenseDto),
    total: count ?? 0,
    page: f.page,
    pageSize: size,
  };
}

export async function getExpense(db: Db, id: string): Promise<ExpenseView> {
  const { data, error } = await db.from("project_expenses").select(COLS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Expense not found.");
  return toExpenseDto(data as unknown as Row);
}

/** Derived per-project totals (a database view over the rows: nothing is stored). */
export async function expenseTotals(db: Db, projectId?: string): Promise<ExpenseTotal[]> {
  let q = db.from("project_expense_totals").select("project_id, expense_count, total_amount");
  if (projectId) q = q.eq("project_id", projectId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map((t) => ({
    projectId: t.project_id ?? "",
    expenseCount: t.expense_count ?? 0,
    totalAmount: t.total_amount ?? 0,
  }));
}

/** ACTIVE expense heads from the masters. EMPTY until the client supplies the list (CD-16b): adding is then disabled. */
export async function listExpenseHeadOptions(db: Db): Promise<ExpenseOption[]> {
  const { data, error } = await db
    .from("master_items")
    .select("id, label")
    .eq("master_type", "expense_head")
    .eq("is_active", true)
    .order("sort_order")
    .order("label");
  if (error) throw error;
  return (data ?? []).map((m) => ({ id: m.id, label: m.label }));
}

/** Every head ever used or still available (active or not), for the list filter: historical rows may reference an inactive head. */
export async function listExpenseHeadFilter(db: Db): Promise<ExpenseOption[]> {
  const { data, error } = await db
    .from("master_items")
    .select("id, label")
    .eq("master_type", "expense_head")
    .order("sort_order")
    .order("label");
  if (error) throw error;
  return (data ?? []).map((m) => ({ id: m.id, label: m.label }));
}

export type AddExpenseInput = {
  projectId: string;
  expenseHeadId: string;
  amount: number;
  idempotencyKey: string;
  expenseDate?: string;
  description?: string;
};

/** The ONLY write path: one authorised database function (permission, scope, project, head, amount, idempotency). */
export async function addExpense(
  db: Db,
  v: AddExpenseInput,
): Promise<{ id: string; replayed: boolean }> {
  const { data, error } = await db.rpc("rpc_add_project_expense", {
    p_project_id: v.projectId,
    p_expense_head_id: v.expenseHeadId,
    p_amount: v.amount,
    p_idempotency_key: v.idempotencyKey,
    p_expense_date: v.expenseDate ?? undefined,
    p_description: v.description ?? undefined,
  });
  if (error) throw error;
  return data as { id: string; replayed: boolean };
}

export type EditExpenseInput = { expenseHeadId: string; amount: number; expenseDate: string; description?: string };

/** Edit (expenses.edit): head / amount / date / description. The database function checks permission, state and the head. */
export async function editExpense(db: Db, id: string, v: EditExpenseInput): Promise<{ id: string }> {
  const { data, error } = await db.rpc("rpc_edit_project_expense", {
    p_id: id,
    p_expense_head_id: v.expenseHeadId,
    p_amount: v.amount,
    p_expense_date: v.expenseDate,
    p_description: v.description ?? "",
  });
  if (error) throw error;
  return data as { id: string };
}

/** Void (expenses.delete): soft, reason required, final. Never a hard delete. */
export async function voidExpense(db: Db, id: string, reason: string): Promise<{ id: string }> {
  const { data, error } = await db.rpc("rpc_void_project_expense", { p_id: id, p_reason: reason });
  if (error) throw error;
  return data as { id: string };
}
