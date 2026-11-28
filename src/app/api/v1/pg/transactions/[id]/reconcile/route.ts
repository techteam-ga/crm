import { hasAction } from "@/lib/permissions";
import { reconcileSchema } from "@/lib/schemas";
import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { reconcileTransaction } from "@/server/services/gateway";

/** PGW-005: mark an online payment reconciled with a note. Needs the special action payment.reconcile (re-checked, with the note rules, in the database function; audited there). */
export const POST = protectedRoute(
  { permission: { module: "online_payments", action: "view" }, body: reconcileSchema },
  async ({ session, params, body }) => {
    if (!hasAction(session.access, "payment.reconcile"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    return reconcileTransaction(session.db, uuidParam(params, "id"), body.note);
  },
);
