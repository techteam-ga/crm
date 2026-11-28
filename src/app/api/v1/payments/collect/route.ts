import { paymentCollectQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listCollections } from "@/server/services/payment-collect";

/** Payment Collect: per-booking billed / collected / remaining + the KPI summary. Same permission as the Payments list (accounts.view). */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: paymentCollectQuerySchema },
  async ({ session, query }) => listCollections(session.db, query),
);
