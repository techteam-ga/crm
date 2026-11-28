import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicEnv } from "@/lib/env";
import { hardenCookieOptions } from "@/server/auth/cookies";
import type { Database } from "@/types/database.types";

/**
 * Server Supabase client scoped to the caller's session (anon key + user JWT),
 * so Row Level Security stays enforced (SRS SEC-04). Session cookies are written httpOnly.
 */
export async function createSupabaseUserClient() {
  const env = getPublicEnv();
  const cookieStore = await cookies();
  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (items) => {
          try {
            items.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, hardenCookieOptions(options)),
            );
          } catch {
            // Called from a Server Component where cookies are read-only; safe to ignore.
          }
        },
      },
    },
  );
}
