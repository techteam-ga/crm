import { securitySettingsSchema } from "@/lib/schemas";
import { invalidateSecuritySettings } from "@/server/auth/supabase-adapters";
import { protectedRoute } from "@/server/http/handler";
import { readSecuritySettings, saveSecuritySettings } from "@/server/services/security-settings";

/** Dedicated endpoint for the four Week-1 auth settings. There is deliberately NO generic settings editor API. */
export const GET = protectedRoute(
  { permission: { module: "settings_security", action: "view" } },
  async ({ session }) => readSecuritySettings(session.db),
);

export const PUT = protectedRoute(
  { permission: { module: "settings_security", action: "edit" }, body: securitySettingsSchema },
  async ({ session, body }) => {
    await saveSecuritySettings(session.db, body);
    invalidateSecuritySettings();
    return readSecuritySettings(session.db);
  },
);
