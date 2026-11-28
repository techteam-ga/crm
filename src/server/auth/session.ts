import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { ACTIVITY_COOKIE, type Panel } from "@/lib/constants";
import { createSupabaseUserClient } from "@/server/db/user-client";
import { getServerEnv } from "@/server/env";
import { buildAccess, type Access } from "@/lib/permissions";
import type { Database } from "@/types/database.types";
import { isInactive, verifyActivity } from "./activity";
import { getSecuritySettings } from "./supabase-adapters";

export type Session = {
  authUserId: string;
  userId: string;
  fullName: string;
  role: { id: string; name: string; panel: Panel; isSystem: boolean };
  mustChangePassword: boolean;
  access: Access;
  timeoutMinutes: number;
  /** User-scoped client: every query runs under the caller's JWT, so RLS is the second wall. */
  db: SupabaseClient<Database>;
};

export type SessionState =
  { status: "ok"; session: Session } | { status: "anonymous" | "expired" | "unavailable" };

/**
 * Resolves the caller's session from cookies and validates, in order (Milestone 3 §7):
 *   1. a Supabase session validated with the Auth server (getUser — never trusts an unverified cookie);
 *   2. the signed inactivity cookie (FR-AUT-005) — fail closed when missing, forged or stale;
 *   3. an existing, active, unlocked public.users profile with an ACTIVE role;
 *   4. the role's grants + special actions (RLS exposes only the caller's own role).
 * Module/action/scope checks then use these via server/permissions/evaluate.ts.
 */
export async function loadSession(now: number = Date.now()): Promise<SessionState> {
  const db = await createSupabaseUserClient();
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return { status: "anonymous" };

  const settings = await getSecuritySettings();
  const jar = await cookies();
  const act = verifyActivity(getServerEnv().SESSION_SECRET, jar.get(ACTIVITY_COOKIE)?.value);
  if (!act || act.u !== auth.user.id || isInactive(act.t, settings.sessionTimeoutMinutes, now)) {
    return { status: "expired" };
  }

  const { data: profile } = await db
    .from("users")
    .select("id, user_id, full_name, role_id, status, must_change_password, locked_until")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (!profile || profile.status !== "active") return { status: "unavailable" };
  if (profile.locked_until && new Date(profile.locked_until).getTime() > now)
    return { status: "unavailable" };

  const { data: role } = await db
    .from("roles")
    .select("id, name, panel, is_system, is_active")
    .eq("id", profile.role_id)
    .maybeSingle();
  if (!role || !role.is_active) return { status: "unavailable" };

  const [{ data: rows }, { data: acts }] = await Promise.all([
    db
      .from("role_permissions")
      .select("module_key, can_view, can_add, can_edit, can_delete, data_scope")
      .eq("role_id", role.id),
    db.from("role_action_grants").select("action_key").eq("role_id", role.id),
  ]);

  return {
    status: "ok",
    session: {
      authUserId: auth.user.id,
      userId: profile.user_id,
      fullName: profile.full_name,
      role: { id: role.id, name: role.name, panel: role.panel as Panel, isSystem: role.is_system },
      mustChangePassword: profile.must_change_password,
      access: buildAccess(
        role.is_system,
        rows ?? [],
        (acts ?? []).map((a) => a.action_key),
      ),
      timeoutMinutes: settings.sessionTimeoutMinutes,
      db,
    },
  };
}
