import { can } from "@/lib/permissions";
import { gatewayFakeDriveSchema } from "@/lib/schemas";
import { FakeGateway } from "@/server/gateway/fake";
import { getGatewayAdapter } from "@/server/gateway";
import { AppError } from "@/server/http/errors";
import { protectedRoute } from "@/server/http/handler";
import { adminGatewayRpc, processWebhook } from "@/server/services/gateway";

/**
 * DEVELOPMENT ONLY. Plays the part of the payer at the FAKE gateway so the checkout UI can be exercised without Razorpay: it records the
 * attempt in the in-memory fake, optionally delivers the fake gateway's signed webhook to the real webhook handler, and returns what the
 * browser checkout would hand back. 404 unless the fake adapter is active and this is not production.
 */
export const POST = protectedRoute(
  { permission: { module: "accounts", action: "add" }, body: gatewayFakeDriveSchema },
  async ({ session, body }) => {
    const adapter = getGatewayAdapter();
    if (!(adapter instanceof FakeGateway) || process.env.NODE_ENV === "production")
      throw new AppError(404, "NOT_FOUND", "Not found.");
    if (!can(session.access, "online_payments", "view"))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const checkout = adapter.attempt(body.orderId, body.scenario);
    let webhook: string | null = null;
    if (body.deliverWebhook) {
      const w = adapter.webhookFor(checkout.paymentId);
      const r = await processWebhook({ adapter, rpc: adminGatewayRpc }, w.body, {
        signature: w.headers["x-razorpay-signature"],
        eventId: w.headers["x-razorpay-event-id"],
      });
      webhook = r.body.data && "outcome" in r.body.data ? r.body.data.outcome : "rejected";
    }
    return { ...checkout, webhook };
  },
);
