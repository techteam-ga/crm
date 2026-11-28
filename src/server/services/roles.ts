import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Access } from "@/lib/permissions";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;

export async function listRoles(db: Db) {
  const [{ data: roles, error }, { data: users }] = await Promise.all([
    db.from("roles").select("id, name, description, panel, is_system, is_active").order("name"),
    db.from("users").select("role_id"),
  ]);
  if (error) throw error;
  const counts = new Map<string, number>();
  for (const u of users ?? []) counts.set(u.role_id, (counts.get(u.role_id) ?? 0) + 1);
  return (roles ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    panel: r.panel as "admin" | "advisor" | "customer" | "investor",
    isSystem: r.is_system,
    isActive: r.is_active,
    userCount: counts.get(r.id) ?? 0,
  }));
}
export type RoleRow = Awaited<ReturnType<typeof listRoles>>[number];

export async function getRolePermissions(db: Db, roleId: string) {
  const [{ data: grid, error }, { data: acts }] = await Promise.all([
    db
      .from("role_permissions")
      .select("module_key, can_view, can_add, can_edit, can_delete, data_scope")
      .eq("role_id", roleId),
    db.from("role_action_grants").select("action_key").eq("role_id", roleId),
  ]);
  if (error) throw error;
  return { grid: grid ?? [], actions: (acts ?? []).map((a) => a.action_key) };
}

/** Registries for the permission matrix + the CALLER's own holdings (the UI only offers what they may grant). */
export async function getPermissionRegistry(db: Db, access: Access) {
  const [{ data: modules, error }, { data: actions }] = await Promise.all([
    db
      .from("permission_modules")
      .select("key, label, sort_order, released, srs_refs")
      .order("sort_order"),
    db.from("permission_actions").select("key, module_key, label, srs_refs").order("key"),
  ]);
  if (error) throw error;
  return { modules: modules ?? [], actions: actions ?? [], holdings: access };
}

export async function replaceRolePermissions(
  db: Db,
  roleId: string,
  grid: Database["public"]["Tables"]["role_permissions"]["Insert"][] | Record<string, unknown>[],
  actions: string[],
) {
  const { error } = await db.rpc("rpc_replace_role_permissions", {
    p_role_id: roleId,
    p_grid: grid as never,
    p_actions: actions,
  });
  if (error) throw error;
}
