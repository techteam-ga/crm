import "server-only";
import { createSupabaseUserClient } from "@/server/db/user-client";
import type { AuthDeps } from "./ports";
import {
  createSupabaseAdmin,
  createSupabaseAuthRepo,
  createSupabaseGateway,
} from "./supabase-adapters";

/** Production wiring for the current request (cookie-bound gateway + service-role admin/repo). */
export async function createRequestAuthDeps(): Promise<AuthDeps> {
  const client = await createSupabaseUserClient();
  return {
    gateway: createSupabaseGateway(client),
    admin: createSupabaseAdmin(),
    repo: createSupabaseAuthRepo(),
  };
}
