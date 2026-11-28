import { ownCheckoutSchema } from "@/lib/portal";
import { FakeGateway } from "@/server/gateway/fake";
import { getGatewayAdapter } from "@/server/gateway";
import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";
import { adminGatewayRpc } from "@/server/services/gateway";
import { myCustomer } from "@/server/services/portal";
import { simulateOwnCheckout } from "@/server/services/portal-pay";

/**
 * DEVELOPMENT ONLY: the FAKE gateway checkout for the customer's OWN order (no Razorpay call exists). 404 unless the fake adapter is active and this is
 * not production. Returns the server's verdict for the transaction; "Processing" is never "paid".
 */
export const POST = protectedRoute(
  { permission: { module: "online_payments", action: "add" }, body: ownCheckoutSchema },
  async ({ session, body }) => {
    const adapter = getGatewayAdapter();
    if (!(adapter instanceof FakeGateway) || process.env.NODE_ENV === "production")
      throw new AppError(404, "NOT_FOUND", "Not found.");
    const me = await myCustomer(session.db, session.authUserId);
    return simulateOwnCheckout({ db: session.db, adapter, rpc: adminGatewayRpc }, me.id, body);
  },
);
