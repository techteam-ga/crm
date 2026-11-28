import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { issueReceipt } from "@/server/services/receipts";

/** Issue the canonical receipt for a payment recorded before receipts existed (idempotent). 201 = issued now, 200 = it already existed. */
export const POST = protectedRoute(
  { permission: { module: "accounts", action: "add" } },
  async ({ session, params }) => {
    const r = await issueReceipt(session.db, uuidParam(params, "id"));
    return json(r, r.replayed ? 200 : 201);
  },
);
