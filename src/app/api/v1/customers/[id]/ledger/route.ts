import { z } from "zod";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { customerLedger } from "@/server/services/payments";

const ledgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Customer ledger (SRS §14 GET /customers/{id}/ledger): paginated debit / credit entries, optional date range; totals cover ALL entries. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: ledgerQuerySchema },
  async ({ session, params, query }) =>
    customerLedger(session.db, uuidParam(params, "id"), query),
);
