import { createBrowserClient } from "@supabase/ssr";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/types/database.types";

/**
 * Browser Supabase client — anon key only, subject to RLS.
 * Foundation only (Milestone 1): authentication is NOT wired up yet.
 * Per the approved plan, login runs through /api/v1/auth/*, not this client.
 */
export function createSupabaseBrowserClient() {
  const env = getPublicEnv();
  return createBrowserClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}
