import { z } from "zod";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { archiveNotification } from "@/server/services/notifications";

/** Archive (or restore, with { archive: false }) ONE of the caller's own notifications. Someone else's id is a 404. */
export const POST = protectedRoute(
  { permission: { module: "notifications", action: "view" }, body: z.object({ archive: z.boolean().default(true) }) },
  async ({ session, params, body }) => archiveNotification(session.db, uuidParam(params, "id"), body.archive),
);
