import { auditQuerySchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { listAuditLogs } from "@/server/services/audit";

/** Read-only. No POST/PATCH/DELETE exists for audit logs. */
export const GET = protectedRoute(
  { permission: { module: "settings_audit_log", action: "view" }, query: auditQuerySchema },
  async ({ session, query }) => listAuditLogs(session.db, query),
);
