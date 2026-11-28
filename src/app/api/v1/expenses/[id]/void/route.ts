import { reasonSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { voidExpense } from "@/server/services/expenses";

/** Void (P32 "Delete" = soft void, never a hard delete). Needs expenses.delete; a written reason is required; final. */
export const POST = protectedRoute(
  { permission: { module: "expenses", action: "delete" }, body: reasonSchema },
  async ({ session, params, body }) => voidExpense(session.db, uuidParam(params, "id"), body.reason),
);
