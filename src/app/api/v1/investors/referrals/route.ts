import { protectedRoute } from "@/server/http/handler";
import { myReferrals } from "@/server/services/career";

/** "Own referrals" (Table 9): investors who joined with the caller's Sponsor Code. List and payment status only: no amounts. */
export const GET = protectedRoute(
  { permission: { module: "investors", action: "view" } },
  async ({ session }) => ({ referrals: await myReferrals(session.db) }),
);
