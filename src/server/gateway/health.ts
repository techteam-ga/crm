import "server-only";
import type { GatewayConnectionResult } from "@/lib/gateway-settings";
import { GATEWAY_ENV } from "./configuration";
import { getGatewayAdapter } from "./index";

/**
 * Test Connection (G15, FR-PGW-006). A LOCAL adapter self-check: it never makes a network call and never touches Razorpay (CLAUDE.md: no real
 * Razorpay until its external prerequisites exist). With the FAKE adapter it proves the adapter wiring answers (identity, signature rejection,
 * unknown-payment lookup). With the real adapter selected but not built, or with nothing configured, it reports FAILURE with the reason: it
 * never reports a made-up success. The result carries no credential, key id or hint of one.
 */
export async function testGatewayConnection(
  env: Record<string, string | undefined> = process.env,
): Promise<GatewayConnectionResult> {
  const adapter = getGatewayAdapter();
  if (!adapter) {
    const selected = env[GATEWAY_ENV.adapter] === "razorpay" ? "razorpay" : "none";
    return {
      ok: false,
      adapter: selected,
      message:
        selected === "razorpay"
          ? "The real Razorpay adapter is not available in this build, so nothing was contacted."
          : "No gateway adapter is configured on the server.",
      checks: [{ name: "Adapter available", ok: false }],
    };
  }
  const checks: { name: string; ok: boolean }[] = [{ name: "Adapter available", ok: true }];
  try {
    checks.push({ name: "Public key id present", ok: adapter.keyId.length > 0 });
    checks.push({
      name: "Rejects an unsigned webhook",
      ok: adapter.verifyWebhookSignature("{}", null) === false,
    });
    checks.push({
      name: "Rejects a wrong webhook signature",
      ok: adapter.verifyWebhookSignature("{}", "00") === false,
    });
    checks.push({
      name: "Unknown payment lookup answers",
      ok: (await adapter.fetchPayment("health_check_unknown")) === null,
    });
  } catch {
    checks.push({ name: "Adapter answered without error", ok: false });
  }
  const ok = checks.every((c) => c.ok);
  return {
    ok,
    adapter: adapter.name,
    message: ok
      ? "The fake adapter answered every check. This was a local self-check: no request was sent to any gateway."
      : "The adapter did not pass every check.",
    checks,
  };
}
