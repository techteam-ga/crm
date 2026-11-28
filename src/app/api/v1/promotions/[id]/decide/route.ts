import { promotionDecisionSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { decidePromotion } from "@/server/services/career";

/** Approve / reject a ZBM / EBP / CBP promotion (needs the promotion.approve action; the database re-checks it). */
export const POST = protectedRoute(
  { permission: { module: "career", action: "view" }, body: promotionDecisionSchema },
  async ({ session, params, body }) => decidePromotion(session.db, uuidParam(params, "id"), body),
);
