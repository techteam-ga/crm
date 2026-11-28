import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserDb } from "@/server/auth/admin-users-service";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

/** UserDb over the CALLER's JWT: RLS, role-authority checks and guard triggers all apply. */
export function createUserDb(db: Db): UserDb {
  return {
    async insertProfile(row) {
      const { error } = await db.from("users").insert(row);
      if (error) throw error;
    },
    async setStatus(target, status) {
      const { error } = await db.rpc("rpc_set_user_status", { p_target: target, p_status: status });
      if (error) throw error;
    },
    async assignableRoleIds() {
      const { data, error } = await db.rpc("rpc_assignable_roles");
      if (error) throw error;
      return (data ?? []).map((r) => r.id);
    },
  };
}

export const USER_PAGE_SIZE = 25;
const safe = (s: string) => s.replace(/[^A-Za-z0-9._ -]/g, "").trim();

/**
 * Users list (Settings > Users), paged IN SQL with an exact count. `q` matches User ID, name or role name (the role match is resolved to role ids
 * first). Read over the caller's JWT, so RLS decides which users are visible.
 */
export async function listUsers(db: Db, f: { q?: string; page?: number; pageSize?: number } = {}) {
  const size = f.pageSize ?? USER_PAGE_SIZE;
  const page = Math.max(1, f.page ?? 1);
  const term = f.q ? safe(f.q) : "";
  const { data: roles, error: re } = await db.from("roles").select("id, name, panel, is_system");
  if (re) throw re;
  let q = db
    .from("users")
    .select(
      "id, user_id, full_name, role_id, status, must_change_password, locked_until, last_login_at, created_at",
      { count: "exact" },
    );
  if (term) {
    const roleIds = (roles ?? [])
      .filter((r) => r.name.toLowerCase().includes(term.toLowerCase()))
      .map((r) => r.id);
    q = q.or(
      [`user_id.ilike.*${term}*`, `full_name.ilike.*${term}*`, ...(roleIds.length ? [`role_id.in.(${roleIds.join(",")})`] : [])].join(","),
    );
  }
  const start = (page - 1) * size;
  const { data: users, count, error } = await q
    .order("created_at", { ascending: true })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  const byId = new Map((roles ?? []).map((r) => [r.id, r]));
  const items = (users ?? []).map((u) => ({
    id: u.id,
    userId: u.user_id,
    fullName: u.full_name,
    roleId: u.role_id,
    roleName: byId.get(u.role_id)?.name ?? "—",
    roleIsSystem: byId.get(u.role_id)?.is_system ?? false,
    status: u.status as "active" | "inactive",
    mustChangePassword: u.must_change_password,
    lockedUntil: u.locked_until,
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
  }));
  return { users: items, total: count ?? 0, page, pageSize: size };
}
export type UserRow = Awaited<ReturnType<typeof listUsers>>["users"][number];

export async function assignableRoles(db: Db) {
  const { data, error } = await db.rpc("rpc_assignable_roles");
  if (error) throw error;
  return data ?? [];
}
