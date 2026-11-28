import { notificationListQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listNotifications } from "@/server/services/notifications";

/** The caller's own notifications plus the unread count (the bell). Needs notifications.view; RLS returns only the caller's rows. */
export const GET = protectedRoute(
  { permission: { module: "notifications", action: "view" }, query: notificationListQuerySchema },
  async ({ session, query }) => listNotifications(session.db, query),
);
