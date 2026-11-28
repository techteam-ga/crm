import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SECURITY_KEYS, parseSecuritySettings } from "@/server/settings/security";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

export async function readSecuritySettings(db: Db) {
  const { data, error } = await db
    .from("settings")
    .select("key, value, is_placeholder")
    .in("key", Object.values(SECURITY_KEYS));
  if (error) throw error;
  return parseSecuritySettings(data ?? []);
}

export async function saveSecuritySettings(
  db: Db,
  v: {
    sessionTimeoutMinutes: number;
    maxFailedLogins: number;
    lockoutMinutes: number;
    passwordMinLength: number;
    lockoutConfirmed: boolean;
  },
) {
  const { error } = await db.rpc("rpc_update_security_settings", {
    p_session_timeout_minutes: v.sessionTimeoutMinutes,
    p_max_failed_logins: v.maxFailedLogins,
    p_lockout_minutes: v.lockoutMinutes,
    p_password_min_length: v.passwordMinLength,
    p_lockout_confirmed: v.lockoutConfirmed,
  });
  if (error) throw error;
}
