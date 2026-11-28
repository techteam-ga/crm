import { reasonSchema } from "@/lib/schemas";
import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { reversePayment } from "@/server/services/payments";

/**
 * Reverse a recorded payment (SEC-13: corrections by reversal entries, never deletes or edits). Needs the action payment.reverse; the database function
 * re-checks it. A written reason is required. The original payment, its ledger credit and its receipt are untouched.
 */
export const POST = protectedRoute(
  { permission: { module: "accounts", action: "view" }, body: reasonSchema },
  async ({ session, params, body }) => {
    const r = await reversePayment(session.db, uuidParam(params, "id"), body.reason);
    return json(r, r.replayed ? 200 : 201);
  },
);
