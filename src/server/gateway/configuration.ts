import "server-only";

/**
 * Is the payment gateway configured on THIS server? (FR-PGW-006, SEC-07, CD-15 recommendation: credentials live ONLY in server environment variables.)
 * Reuses the names already reserved in `.env.example` (nothing new is invented). The result is BOOLEANS ONLY: no value, prefix, length or hint of any
 * credential ever leaves this function, and nothing here contacts a gateway (no network call exists in this file).
 *
 *   fake      PAYMENT_GATEWAY_ADAPTER=fake outside production: a TEST-only configuration (no network, refused in production).
 *   razorpay  PAYMENT_GATEWAY_ADAPTER=razorpay AND RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET + RAZORPAY_WEBHOOK_SECRET all present AND the adapter exists.
 *
 * A single set of variable names exists, so "test" and "live" cannot be told apart by the variables alone: both report the same boolean. Separate
 * keys per mode are an open decision (CD-15); a key-type check is deliberately NOT invented here (it must be verified against Razorpay's docs in 3E-E).
 */
export const GATEWAY_ENV = {
  adapter: "PAYMENT_GATEWAY_ADAPTER",
  keyId: "RAZORPAY_KEY_ID",
  keySecret: "RAZORPAY_KEY_SECRET",
  webhookSecret: "RAZORPAY_WEBHOOK_SECRET",
} as const;

/** The real Razorpay adapter does not exist yet (3E-E). Until it does, no real configuration can be "ready", whatever the variables say. */
export const RAZORPAY_ADAPTER_AVAILABLE = false;

export type GatewayConfiguration = {
  adapter: "fake" | "razorpay" | "none";
  test: { configured: boolean };
  live: { configured: boolean };
  /** The real Razorpay adapter code exists in this build. */
  adapterAvailable: boolean;
};

const present = (v: string | undefined) => typeof v === "string" && v.trim().length > 0;

export function gatewayConfiguration(
  env: Record<string, string | undefined> = process.env,
): GatewayConfiguration {
  const selected = env[GATEWAY_ENV.adapter];
  if (selected === "fake" && env.NODE_ENV !== "production")
    return {
      adapter: "fake",
      test: { configured: true },
      live: { configured: false },
      adapterAvailable: RAZORPAY_ADAPTER_AVAILABLE,
    };
  if (selected === "razorpay") {
    const credentials =
      present(env[GATEWAY_ENV.keyId]) &&
      present(env[GATEWAY_ENV.keySecret]) &&
      present(env[GATEWAY_ENV.webhookSecret]);
    const ready = credentials && RAZORPAY_ADAPTER_AVAILABLE;
    return {
      adapter: "razorpay",
      test: { configured: ready },
      live: { configured: ready },
      adapterAvailable: RAZORPAY_ADAPTER_AVAILABLE,
    };
  }
  return {
    adapter: "none",
    test: { configured: false },
    live: { configured: false },
    adapterAvailable: RAZORPAY_ADAPTER_AVAILABLE,
  };
}

/**
 * Which gateway environment variables are set on this server (G15 / FR-PGW-006). MASKED: a credential is reported only as set / not set (never its
 * value, prefix, length or hash). The adapter selector is not a secret, so its value (fake / razorpay) is shown. Keys are never entered, stored in
 * the database or sent to the browser (SEC-07): this is the only way the settings page can describe them.
 */
export function gatewayEnvStatus(
  env: Record<string, string | undefined> = process.env,
): { name: string; set: boolean; secret: boolean; value?: string }[] {
  const sel = env[GATEWAY_ENV.adapter];
  return [
    {
      name: GATEWAY_ENV.adapter,
      set: present(sel),
      secret: false,
      ...(sel === "fake" || sel === "razorpay" ? { value: sel } : {}),
    },
    { name: GATEWAY_ENV.keyId, set: present(env[GATEWAY_ENV.keyId]), secret: true },
    { name: GATEWAY_ENV.keySecret, set: present(env[GATEWAY_ENV.keySecret]), secret: true },
    { name: GATEWAY_ENV.webhookSecret, set: present(env[GATEWAY_ENV.webhookSecret]), secret: true },
  ];
}
