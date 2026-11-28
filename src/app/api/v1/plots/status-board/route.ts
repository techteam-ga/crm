import { protectedRoute } from "@/server/http/handler";
import { statusBoard } from "@/server/services/projects";

/** Plot Status Board (P07 / FR-RPT-003 basis): per-project counts for every status. Read-only; no export in Week 2. */
export const GET = protectedRoute(
  { permission: { module: "plots", action: "view" } },
  async ({ session }) => statusBoard(session.db),
);
