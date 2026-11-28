import { protectedRoute, uuidParam } from "@/server/http/handler";
import { processPromotion } from "@/server/services/career";

/** Process a promotion once the criteria are met (career.edit, full scope). Into ZBM / EBP / CBP it creates an approval request instead. */
export const POST = protectedRoute(
  { permission: { module: "career", action: "edit" } },
  async ({ session, params }) => processPromotion(session.db, uuidParam(params, "id")),
);
