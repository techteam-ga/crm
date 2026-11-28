import { protectedRoute, uuidParam } from "@/server/http/handler";
import { deactivateAssociate } from "@/server/services/associates";

/** P22 "Deactivate (Delete)": never deletes; repeating it returns `changed: false`. No reactivation exists. */
export const POST = protectedRoute(
  { permission: { module: "associates", action: "delete" } },
  async ({ session, params }) => deactivateAssociate(session.db, uuidParam(params, "id")),
);
