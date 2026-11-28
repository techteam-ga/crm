import { cancellationWithdrawSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { withdrawCase } from "@/server/services/cancellations";

export const POST = protectedRoute(
  { superAdminOnly: true, body: cancellationWithdrawSchema },
  async ({ session, params, body }) =>
    withdrawCase(session.db, uuidParam(params, "id"), body.reason),
);
