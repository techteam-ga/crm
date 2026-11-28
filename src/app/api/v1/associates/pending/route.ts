import { protectedRoute } from "@/server/http/handler";
import { listPendingJoins } from "@/server/services/associate-onboarding";

/** Pending join requests visible to the caller (staff: all; an advisor: those placed under his downline — RLS decides). */
export const GET = protectedRoute(
  { permission: { module: "associates", action: "view" } },
  async ({ session }) => {
    const requests = await listPendingJoins(session.db);
    return { requests: [...requests], truncated: requests.truncated };
  },
);
