import { expenseCreateSchema, expenseListQuerySchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { addExpense, listExpenses } from "@/server/services/expenses";

export const GET = protectedRoute(
  { permission: { module: "expenses", action: "view" }, query: expenseListQuerySchema },
  async ({ session, query }) => listExpenses(session.db, query),
);

/** Add a project expense (P32 "Add Expense"). 201 = created, 200 = an identical request was already recorded (idempotent replay). */
export const POST = protectedRoute(
  { permission: { module: "expenses", action: "add" }, body: expenseCreateSchema },
  async ({ session, body }) => {
    const r = await addExpense(session.db, body);
    return json(r, r.replayed ? 200 : 201);
  },
);
