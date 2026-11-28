import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/types/database.types";
import { getServerEnv } from "@/server/env";

/**
 * Service-role client — BYPASSES RLS. Allowed uses (CLAUDE.md): Supabase Auth admin
 * calls and audit writes only. Never import from UI code (enforced by ESLint).
 */
export function createSupabaseAdminClient() {
  const { NEXT_PUBLIC_SUPABASE_URL } = getPublicEnv();
  return createClient<Database>(
    NEXT_PUBLIC_SUPABASE_URL,
    getServerEnv().SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { autoRefreshToken: false, persistSession: false },
    },
  );
}
