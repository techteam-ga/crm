import { investmentVerifySchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { verifyInvestment } from "@/server/services/career";

/** Mark the investor's payment Received & Verified (needs the investment.verify action); only then the sponsor commission is generated. */
export const POST = protectedRoute(
  { permission: { module: "investors", action: "view" }, anyAction: ["investment.verify"], body: investmentVerifySchema },
  async ({ session, params, body }) =>
    verifyInvestment(session.db, uuidParam(params, "id"), body.reference),
);
