import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { testGatewayConnection } from "@/server/gateway/health";
import { protectedRoute } from "@/server/http/handler";

/**
 * Settings > Payment Gateway > Test Connection (G15). Same permission as changing the settings (settings_gateway edit). Runs the local adapter
 * self-check (no Razorpay call) and records who ran it and whether it passed (audit action gateway.connection_tested). No credential is involved.
 */
export const POST = protectedRoute(
  { permission: { module: "settings_gateway", action: "edit" } },
  async ({ session, meta }) => {
    const result = await testGatewayConnection();
    const { error } = await createSupabaseAdminClient().rpc("rpc_audit_gateway_test", {
      p_actor: session.authUserId,
      p_adapter: result.adapter,
      p_ok: result.ok,
      p_ip: (meta.ip ?? null) as unknown as string,
      p_ua: (meta.userAgent ?? null) as unknown as string,
    });
    if (error) throw new Error(`audit write failed: ${error.message}`);
    return result;
  },
);
