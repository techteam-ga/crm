import { expenseEditSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { editExpense, getExpense } from "@/server/services/expenses";

export const GET = protectedRoute(
  { permission: { module: "expenses", action: "view" } },
  async ({ session, params }) => getExpense(session.db, uuidParam(params, "id")),
);

/** Edit (P32 "Edit"): head / amount / date / description. Needs expenses.edit; the database function re-checks it, the head and the state. */
export const PATCH = protectedRoute(
  { permission: { module: "expenses", action: "edit" }, body: expenseEditSchema },
  async ({ session, params, body }) => editExpense(session.db, uuidParam(params, "id"), body),
);
