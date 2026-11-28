import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PenaltySettingsView } from "@/lib/penalty";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

/** Read through the database function (permission settings_penalty.view): only the four penalty values, never any other setting. */
export async function readPenaltySettings(db: Db): Promise<PenaltySettingsView> {
  const { data, error } = await db.rpc("rpc_penalty_settings");
  if (error) throw error;
  return data as unknown as PenaltySettingsView;
}

/** The only write path: the database function re-checks settings_penalty.edit, validates and the settings trigger audits old / new values. */
export async function savePenaltySettings(
  db: Db,
  v: { enabled: boolean; ruleType: "flat" | "percent_of_instalment"; value: number; graceDays: number },
): Promise<PenaltySettingsView> {
  const { data, error } = await db.rpc("rpc_update_penalty_settings", {
    p_enabled: v.enabled,
    p_rule_type: v.ruleType,
    p_value: v.value,
    p_grace_days: v.graceDays,
  });
  if (error) throw error;
  return data as unknown as PenaltySettingsView;
}
