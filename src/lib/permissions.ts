import type { DataScope, PermissionAction } from "@/lib/constants";

export type Grant = {
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
  scope: DataScope;
};
/** A caller's effective access, loaded server-side from the database (never trusted from the client). */
export type Access = {
  /** Holder of the protected system role: implicit full access (supabase/README.md "Bootstrap mechanism"). */
  isSystem: boolean;
  grants: Record<string, Grant>;
  actions: string[];
};

export const can = (a: Access, module: string, action: PermissionAction): boolean =>
  a.isSystem || a.grants[module]?.[action] === true;

/** all | own | self_downline | null (cannot view). self_downline is NOT resolved yet (Week 4). */
export function scopeOf(a: Access, module: string): DataScope | null {
  if (a.isSystem) return "all";
  const g = a.grants[module];
  return g?.view ? g.scope : null;
}

export const hasAction = (a: Access, key: string): boolean => a.isSystem || a.actions.includes(key);

type GrantRow = {
  module_key: string;
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
  data_scope: string;
};

export function buildAccess(isSystem: boolean, rows: GrantRow[], actions: string[]): Access {
  const grants: Record<string, Grant> = {};
  for (const r of rows) {
    grants[r.module_key] = {
      view: r.can_view,
      add: r.can_add,
      edit: r.can_edit,
      delete: r.can_delete,
      scope: (r.data_scope as DataScope) ?? "own",
    };
  }
  return { isSystem, grants, actions };
}
