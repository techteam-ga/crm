import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import {
  createSettingsCache,
  parseSecuritySettings,
  SECURITY_KEYS,
} from "@/server/settings/security";
import type { Database } from "@/types/database.types";
import {
  AuthUnavailableError,
  type AuthAdmin,
  type AuthGateway,
  type AuthRepo,
  type SecuritySettings,
} from "./ports";

type Client = SupabaseClient<Database>;

/** Cookie-bound session operations on the supplied (request/response-scoped) Supabase client. */
export function createSupabaseGateway(client: Client): AuthGateway {
  const env = getPublicEnv();
  const classify = (
    error: { status?: number; code?: string } | null,
  ): "ok" | "invalid" | "error" => {
    if (!error) return "ok";
    // 400 / invalid_credentials = wrong password; anything else (5xx, network) is an outage, not a bad login.
    return error.status === 400 || error.code === "invalid_credentials" ? "invalid" : "error";
  };
  return {
    async signInWithPassword(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      return classify(error);
    },
    async verifyPassword(email, password) {
      const throwaway = createClient<Database>(
        env.NEXT_PUBLIC_SUPABASE_URL,
        env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        },
      );
      const { error } = await throwaway.auth.signInWithPassword({ email, password });
      return classify(error);
    },
    async signOut() {
      await client.auth.signOut();
    },
    async signOutOthers() {
      await client.auth.signOut({ scope: "others" });
    },
    async updatePassword(newPassword) {
      const { error } = await client.auth.updateUser({ password: newPassword });
      return !error;
    },
  };
}

export function createSupabaseAdmin(): AuthAdmin {
  const admin = createSupabaseAdminClient();
  return {
    async createUser(email, password) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error || !data.user)
        throw new AuthUnavailableError(error?.message ?? "createUser failed");
      return { id: data.user.id };
    },
    async deleteUser(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
    },
    async setPassword(id, password) {
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) throw new AuthUnavailableError(error.message);
    },
    async setBanned(id, banned) {
      const { error } = await admin.auth.admin.updateUserById(id, {
        ban_duration: banned ? "876000h" : "none",
      });
      if (error) throw error;
    },
    async getEmail(id) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error) throw new AuthUnavailableError(error.message);
      return data.user?.email ?? null;
    },
  };
}

/** Generated RPC types model every argument as non-null; PostgREST needs absent values sent as explicit nulls. */
const nul = <T>(v: T | null | undefined): T => (v ?? null) as unknown as T;

async function loadSettings(admin: Client): Promise<SecuritySettings> {
  const { data, error } = await admin
    .from("settings")
    .select("key, value, is_placeholder")
    .in("key", Object.values(SECURITY_KEYS));
  if (error) throw new AuthUnavailableError(error.message);
  return parseSecuritySettings(data ?? []);
}

const settingsCache = createSettingsCache(() => loadSettings(createSupabaseAdminClient()));
export const getSecuritySettings = () => settingsCache.get();
export const invalidateSecuritySettings = () => settingsCache.invalidate();

export function createSupabaseAuthRepo(): AuthRepo {
  const admin = createSupabaseAdminClient();
  const check = <T>(res: { data: T; error: { message: string } | null }): T => {
    if (res.error) throw new AuthUnavailableError(res.error.message);
    return res.data;
  };
  return {
    async precheck(userId) {
      const rows = check(await admin.rpc("rpc_auth_login_precheck", { p_user_id: userId }));
      const r = rows?.[0];
      return r
        ? { userUuid: r.user_uuid, status: r.status, roleActive: r.role_active, locked: r.locked }
        : null;
    },
    async recordFailure(userUuid, login, reason, meta) {
      if (userUuid === null) {
        check(
          await admin.rpc("rpc_auth_audit_event", {
            p_action: "auth.login_failed",
            p_actor: nul<string>(null),
            p_login: login,
            p_outcome: "failure",
            p_meta: { reason },
            p_ip: nul<string>(meta.ip),
            p_ua: nul<string>(meta.userAgent),
          }),
        );
        return;
      }
      check(
        await admin.rpc("rpc_auth_record_failure", {
          p_user_uuid: userUuid,
          p_login: login,
          p_reason: reason,
          p_ip: nul<string>(meta.ip),
          p_ua: nul<string>(meta.userAgent),
        }),
      );
    },
    async recordSuccess(userUuid, meta) {
      const r = check(
        await admin.rpc("rpc_auth_record_success", {
          p_user_uuid: userUuid,
          p_ip: nul<string>(meta.ip),
          p_ua: nul<string>(meta.userAgent),
        }),
      ) as {
        ok: boolean;
        reason?: string;
        must_change_password?: boolean;
        panel?: string;
        user_id?: string;
      };
      return r.ok
        ? {
            ok: true,
            mustChangePassword: r.must_change_password === true,
            panel: r.panel ?? "admin",
            userId: r.user_id ?? "",
          }
        : { ok: false, reason: r.reason ?? "unknown" };
    },
    async auditEvent(action, actor, login, outcome, meta, details) {
      check(
        await admin.rpc("rpc_auth_audit_event", {
          p_action: action,
          p_actor: nul<string>(actor),
          p_login: nul<string>(login),
          p_outcome: outcome,
          p_meta: nul<Record<string, never>>(details as Record<string, never> | undefined),
          p_ip: nul<string>(meta.ip),
          p_ua: nul<string>(meta.userAgent),
        }),
      );
    },
    async completePasswordChange(userUuid, meta) {
      check(
        await admin.rpc("rpc_auth_complete_password_change", {
          p_user_uuid: userUuid,
          p_ip: nul<string>(meta.ip),
          p_ua: nul<string>(meta.userAgent),
        }),
      );
    },
    async markPasswordReset(actor, target, meta) {
      check(
        await admin.rpc("rpc_auth_mark_password_reset", {
          p_actor: actor,
          p_target: target,
          p_ip: nul<string>(meta.ip),
          p_ua: nul<string>(meta.userAgent),
        }),
      );
    },
    async unlockUser(actor, target, meta) {
      return check(
        await admin.rpc("rpc_auth_unlock_user", {
          p_actor: actor,
          p_target: target,
          p_ip: nul<string>(meta.ip),
          p_ua: nul<string>(meta.userAgent),
        }),
      ) as boolean;
    },
    getSecuritySettings,
  };
}
