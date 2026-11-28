import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  TEST_CONNECTION_NOTE,
  type GatewayMode,
  type GatewaySettingsView,
} from "@/lib/gateway-settings";
import { gatewayConfiguration, gatewayEnvStatus } from "@/server/gateway/configuration";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

/** The persisted flag + mode (read through the database function: only these two values, only for people allowed to see them) + the booleans. */
export async function readGatewaySettings(db: Db): Promise<GatewaySettingsView> {
  const { data, error } = await db.rpc("rpc_gateway_settings");
  if (error) throw error;
  const v = data as unknown as { enabled: boolean; mode: GatewayMode };
  return {
    enabled: v.enabled === true,
    mode: v.mode === "live" ? "live" : "test",
    configuration: gatewayConfiguration(),
    env: gatewayEnvStatus(),
    testConnection: { available: true, reason: TEST_CONNECTION_NOTE },
  };
}

/**
 * Change the flag / mode. Enabling the gateway in LIVE mode is refused here (clear message) AND again by the database function unless the server's own
 * live configuration is present. The database function is also the permission and audit boundary. Nothing contacts a gateway.
 */
export async function saveGatewaySettings(db: Db, v: { enabled: boolean; mode: GatewayMode }) {
  const liveReady = gatewayConfiguration().live.configured;
  if (v.enabled && v.mode === "live" && !liveReady)
    throw new AppError(
      409,
      "CONFLICT",
      "The gateway cannot be enabled in live mode: the live configuration is not present on the server.",
    );
  const { error } = await db.rpc("rpc_update_gateway_settings", {
    p_enabled: v.enabled,
    p_mode: v.mode,
    p_live_configuration_present: liveReady,
  });
  if (error) throw error;
  return readGatewaySettings(db);
}
