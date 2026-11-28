import { paymentCreateSchema, paymentListQuerySchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { listPayments, recordPayment } from "@/server/services/payments";

export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: paymentListQuerySchema },
  async ({ session, query }) => listPayments(session.db, query),
);

/** Record a manual payment (FR-ACC-007). 201 = created, 200 = an identical request was already recorded (idempotent replay). */
export const POST = protectedRoute(
  { permission: { module: "accounts", action: "add" }, body: paymentCreateSchema },
  async ({ session, body }) => {
    const r = await recordPayment(session.db, body);
    return json(r, r.replayed ? 200 : 201);
  },
);
