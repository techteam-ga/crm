/**
 * Settings > Payment Gateway (FR-PGW-006 / FR-SET-007 / P39). Only the ON / OFF flag and the test / live mode are managed here. Credentials are NEVER
 * entered, stored or shown (environment-only, SEC-07); the configuration status is a pair of booleans.
 */
export const GATEWAY_MODES = ["test", "live"] as const;
export type GatewayMode = (typeof GATEWAY_MODES)[number];

export type GatewaySettingsView = {
  enabled: boolean;
  mode: GatewayMode;
  configuration: {
    adapter: "fake" | "razorpay" | "none";
    test: { configured: boolean };
    live: { configured: boolean };
    adapterAvailable: boolean;
  };
  /** Which server environment variables are set: MASKED status only (a secret is never returned, not even a prefix or length). */
  env: GatewayEnvStatus[];
  /** Test Connection runs the adapter self-check (G15). It never contacts Razorpay and never reports a made-up success. */
  testConnection: { available: boolean; reason: string };
};

export type GatewayEnvStatus = {
  name: string;
  set: boolean;
  /** true = a credential: only "set / not set" is ever shown. The adapter selector is not a secret and its value is shown. */
  secret: boolean;
  value?: string;
};

export type GatewayConnectionResult = {
  ok: boolean;
  adapter: "fake" | "razorpay" | "none";
  message: string;
  checks: { name: string; ok: boolean }[];
};

export const TEST_CONNECTION_UNAVAILABLE = "Available after Razorpay configuration";
export const TEST_CONNECTION_NOTE =
  "Runs a local self-check of the configured adapter. No request is sent to Razorpay.";
