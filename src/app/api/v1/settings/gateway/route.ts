import { gatewaySettingsSchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { readGatewaySettings, saveGatewaySettings } from "@/server/services/gateway-settings";

/**
 * Dedicated endpoint for the payment-gateway flag and mode (FR-PGW-006). Needs the narrow permission module settings_gateway (view / edit); the database
 * functions re-check it. The response carries booleans about configuration, NEVER a credential. There is deliberately no generic settings editor API.
 */
export const GET = protectedRoute(
  { permission: { module: "settings_gateway", action: "view" } },
  async ({ session }) => readGatewaySettings(session.db),
);

export const PUT = protectedRoute(
  { permission: { module: "settings_gateway", action: "edit" }, body: gatewaySettingsSchema },
  async ({ session, body }) => saveGatewaySettings(session.db, body),
);
