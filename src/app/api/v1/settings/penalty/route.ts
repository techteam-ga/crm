import { penaltySettingsSchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { readPenaltySettings, savePenaltySettings } from "@/server/services/penalty-settings";

/** Settings > Late Penalty (BRD API GET/PUT /settings/penalty). Needs the narrow module settings_penalty (view / edit); the database functions re-check it. */
export const GET = protectedRoute(
  { permission: { module: "settings_penalty", action: "view" } },
  async ({ session }) => readPenaltySettings(session.db),
);

export const PUT = protectedRoute(
  { permission: { module: "settings_penalty", action: "edit" }, body: penaltySettingsSchema },
  async ({ session, body }) => savePenaltySettings(session.db, body),
);
