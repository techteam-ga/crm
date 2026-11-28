import { emiRedDecisionSchema } from "@/lib/schemas";
import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { hasAction } from "@/lib/permissions";
import { decideRed } from "@/server/services/emi";

/** SRS §14 POST /emi/red-approvals/{id}/approve — needs the special action emi_red.approve; a remark is required (EMI-007). */
export const POST = protectedRoute(
  { permission: { module: "emi", action: "view" }, body: emiRedDecisionSchema },
  async ({ session, params, body }) => {
    if (!hasAction(session.access, "emi_red.approve"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    return decideRed(session.db, uuidParam(params, "id"), "approved", body.remark);
  },
);
