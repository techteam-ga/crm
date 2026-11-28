import { receiptListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listReceipts } from "@/server/services/receipts";

export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query: receiptListQuerySchema },
  async ({ session, query }) => listReceipts(session.db, query),
);
