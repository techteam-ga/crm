import { protectedRoute, uuidParam } from "@/server/http/handler";
import { careerProgress } from "@/server/services/career";

/** Target progress (FR-CAR-006): own / downline / all by the career data scope; anything else is a 404. */
export const GET = protectedRoute(
  { permission: { module: "career", action: "view" } },
  async ({ session, params }) => careerProgress(session.db, uuidParam(params, "id")),
);
