import { emiListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listEmi } from "@/server/services/emi";

/** SRS §14 GET /emi?colour=&project= — bookings with an EMI schedule and their derived EMI colour. */
export const GET = protectedRoute(
  { permission: { module: "emi", action: "view" }, query: emiListQuerySchema },
  async ({ session, query }) => listEmi(session.db, query),
);
