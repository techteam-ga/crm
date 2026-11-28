import { protectedRoute, uuidParam } from "@/server/http/handler";
import { markNotificationRead } from "@/server/services/notifications";

/** Mark ONE of the caller's own notifications read (P35 "Mark Read"). Someone else's id is a 404. */
export const POST = protectedRoute(
  { permission: { module: "notifications", action: "view" } },
  async ({ session, params }) => markNotificationRead(session.db, uuidParam(params, "id")),
);
