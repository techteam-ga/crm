import { protectedRoute } from "@/server/http/handler";
import { markAllNotificationsRead } from "@/server/services/notifications";

/** Mark every unread notification of the caller read (P35 "Mark All Read"). */
export const POST = protectedRoute(
  { permission: { module: "notifications", action: "view" } },
  async ({ session }) => markAllNotificationsRead(session.db),
);
