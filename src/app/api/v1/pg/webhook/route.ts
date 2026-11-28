import type { NextRequest } from "next/server";
import { getGatewayAdapter } from "@/server/gateway";
import { handleWebhookRequest, webhookTiers } from "@/server/gateway/http";
import { gatewayLimits } from "@/server/gateway/limits";
import { adminGatewayRpc } from "@/server/services/gateway";
import { ensureReceiptPdfAsService } from "@/server/services/receipts";

/**
 * SRS §14 POST /pg/webhook — PUBLIC, machine-to-machine (no session, no cookies). The whole request pipeline (content type, declared size, SHARED
 * rate limit, bounded raw-body read, signature over the RAW bytes, then the idempotent database function) lives in `handleWebhookRequest`, where its
 * order is frozen and tested. Always 2xx for a verified, durably handled event (so the gateway stops retrying); 4xx for anything unverified or refused;
 * 429 / 503 (with Retry-After) when throttled or when the limiter is unavailable. Secrets never appear in a response or a log.
 */
export async function POST(req: NextRequest) {
  const limits = gatewayLimits();
  return handleWebhookRequest(req, {
    adapter: getGatewayAdapter(),
    rpc: adminGatewayRpc,
    tiers: webhookTiers(limits),
    limits,
    afterPosted: async (o) => {
      if (o.receiptId) await ensureReceiptPdfAsService(o.receiptId);
    },
  });
}
