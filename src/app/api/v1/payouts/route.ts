import { payoutGenerateSchema, payoutQuerySchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { generatePayouts, listPayouts } from "@/server/services/commissions";

/** Payouts by stage (P31, FR-PAY-001). */
export const GET = protectedRoute(
  { permission: { module: "commission_payout", action: "view" }, query: payoutQuerySchema },
  async ({ session, query }) => listPayouts(session.db, query),
);

/** Generate payouts from unpaid commission (needs the payout.generate action; the database re-checks it). */
export const POST = protectedRoute(
  {
    permission: { module: "commission_payout", action: "view" },
    anyAction: ["payout.generate"],
    body: payoutGenerateSchema,
  },
  async ({ session, body }) =>
    json(await generatePayouts(session.db, body.associateId ?? null), 201),
);
