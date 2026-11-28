import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CheckoutInfo, GatewayStatus, GatewayTransactionView } from "@/lib/gateway";
import { FakeGateway } from "@/server/gateway/fake";
import type { GatewayAdapter } from "@/server/gateway/port";
import { AppError } from "@/server/http/errors";
import {
  getGatewayTransaction,
  handleCheckoutCallback,
  processWebhook,
  type GatewayRpc,
} from "@/server/services/gateway";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

export type OwnOrderInput = {
  bookingId: string;
  /** DERIVED by the server from the login link; never taken from the client. */
  customerId: string;
  amount: number;
  paymentTypeId: string;
  paymentModeId: string;
  instalmentId?: string | null;
  idempotencyKey: string;
};

/**
 * Customer Pay Now (FR-PGW-002, scope 'own'). Same three steps as the staff flow (database records the intended order -> gateway creates its order ->
 * order id attached once) but through rpc_create_own_gateway_order, which re-derives the customer from auth.uid() and answers "not found" for anything
 * that is not the caller's own booking. Only the FAKE adapter exists; this never posts money (the verified webhook / server fetch does, 3E-B).
 */
export async function createGatewayOrderOwn(
  deps: { db: Db; adapter: GatewayAdapter; rpc: GatewayRpc },
  v: OwnOrderInput,
): Promise<CheckoutInfo> {
  const create = async () => {
    const { data, error } = await deps.db.rpc("rpc_create_own_gateway_order", {
      p_booking_id: v.bookingId,
      p_customer_id: v.customerId,
      p_amount: v.amount,
      p_payment_type_id: v.paymentTypeId,
      p_payment_mode_id: v.paymentModeId,
      p_idempotency_key: v.idempotencyKey,
      p_instalment_id: (v.instalmentId ?? null) as string,
    });
    if (error) throw error;
    return data as {
      id: string;
      replayed: boolean;
      status: GatewayStatus;
      gateway_order_id: string | null;
      amount_paise: number;
    };
  };
  let r = await create();
  if (!r.gateway_order_id) {
    if (r.status !== "created")
      throw new AppError(409, "CONFLICT", "This online payment can no longer be started.");
    const o = await deps.adapter.createOrder({
      receipt: r.id,
      amountPaise: r.amount_paise,
      currency: "INR",
    });
    try {
      await deps.rpc("rpc_attach_gateway_order", { p_id: r.id, p_order_id: o.orderId });
      r = { ...r, gateway_order_id: o.orderId };
    } catch (e) {
      r = await create(); // a concurrent duplicate attached first: use that order
      if (!r.gateway_order_id) throw e;
    }
  }
  return {
    transactionId: r.id,
    orderId: r.gateway_order_id as string,
    amountPaise: Number(r.amount_paise),
    currency: "INR",
    keyId: deps.adapter.keyId,
    fake: deps.adapter.isFake,
    replayed: r.replayed,
    status: r.status,
  };
}

/**
 * DEVELOPMENT ONLY (fake adapter, non-production, checked by the route): plays the payer for ONE of the caller's own orders, delivers the fake gateway's
 * signed webhook, hands the browser response to the informational callback, and returns the server's verdict. The order must be the caller's own
 * (RLS scope 'own' + the derived customer): any other order id is "not found".
 */
export async function simulateOwnCheckout(
  deps: { db: Db; adapter: FakeGateway; rpc: GatewayRpc },
  customerId: string,
  v: { orderId: string; scenario: "pay" | "authorize" | "fail" },
): Promise<GatewayTransactionView> {
  const { data, error } = await deps.db
    .from("pg_transactions")
    .select("id")
    .eq("gateway_order_id", v.orderId)
    .eq("customer_id", customerId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Online payment not found.");
  const checkout = deps.adapter.attempt(v.orderId, v.scenario);
  if (v.scenario !== "authorize") {
    const w = deps.adapter.webhookFor(checkout.paymentId);
    await processWebhook({ adapter: deps.adapter, rpc: deps.rpc }, w.body, {
      signature: w.headers["x-razorpay-signature"],
      eventId: w.headers["x-razorpay-event-id"],
    });
  }
  await handleCheckoutCallback(
    { adapter: deps.adapter, rpc: deps.rpc },
    { orderId: checkout.orderId, paymentId: checkout.paymentId, signature: checkout.signature },
  );
  return getGatewayTransaction(deps.db, data.id);
}
