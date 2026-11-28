-- SIGNATURE · Week 1 · Migration 7/7 — RLS policies and table privileges.
-- Refs: SEC-03, SEC-04, SEC-09; DATABASE_SCHEMA_PLAN §6. Default posture is DENY: RLS was enabled
-- in each table's migration and nothing is permitted except what is created below. Every policy
-- requires app.is_active() (existing, active, unlocked user with an active role).
-- "Server only" = service role (bypasses RLS) — never reachable from the browser.

-- ---- privileges (anon gets nothing) -------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;

grant select on public.permission_modules, public.permission_actions,
                public.role_permissions, public.role_action_grants,
                public.master_types, public.settings, public.audit_logs to authenticated;
grant select, insert, update, delete on public.roles to authenticated;
grant select, insert, update on public.users, public.ranks, public.master_items to authenticated;

-- service_role keeps Supabase's default table privileges, EXCEPT it can never rewrite history.
revoke update, delete, truncate on public.audit_logs from service_role;

-- ---- permission registries: any active user may read; no end-user writes -------------------------
create policy permission_modules_select on public.permission_modules
  for select to authenticated using (app.is_active());
create policy permission_actions_select on public.permission_actions
  for select to authenticated using (app.is_active());

-- ---- roles ------------------------------------------------------------------------------------
create policy roles_select on public.roles for select to authenticated
  using (app.is_active() and (id = (select role_id from app.current_user_row()) or app.has_permission('settings_roles', 'view')));
create policy roles_insert on public.roles for insert to authenticated
  with check (app.has_permission('settings_roles', 'add') and not is_system);
create policy roles_update on public.roles for update to authenticated
  using (app.has_permission('settings_roles', 'edit') and not is_system)
  with check (app.has_permission('settings_roles', 'edit') and not is_system);
create policy roles_delete on public.roles for delete to authenticated
  using (app.has_permission('settings_roles', 'delete') and not is_system);

-- ---- role grants: readable; written ONLY through app.replace_role_permissions() ------------------
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (app.is_active() and (role_id = (select role_id from app.current_user_row()) or app.has_permission('settings_roles', 'view')));
create policy role_action_grants_select on public.role_action_grants for select to authenticated
  using (app.is_active() and (role_id = (select role_id from app.current_user_row()) or app.has_permission('settings_roles', 'view')));

-- ---- users --------------------------------------------------------------------------------------
-- Column-level protections and the Super Admin guards live in triggers (migration 3).
create policy users_select on public.users for select to authenticated
  using (app.is_active() and (id = auth.uid() or app.has_permission('settings_users', 'view')));
create policy users_insert on public.users for insert to authenticated
  with check (app.has_permission('settings_users', 'add'));
create policy users_update on public.users for update to authenticated
  using (app.has_permission('settings_users', 'edit'))
  with check (app.has_permission('settings_users', 'edit'));
-- no DELETE policy and no DELETE privilege: users are deactivated, never deleted.

-- ---- masters (lookup data: any active user reads; `masters` permission writes) -------------------
create policy ranks_select on public.ranks for select to authenticated using (app.is_active());
create policy ranks_insert on public.ranks for insert to authenticated with check (app.has_permission('masters', 'add'));
create policy ranks_update on public.ranks for update to authenticated
  using (app.has_permission('masters', 'edit')) with check (app.has_permission('masters', 'edit'));

create policy master_types_select on public.master_types for select to authenticated using (app.is_active());

create policy master_items_select on public.master_items for select to authenticated using (app.is_active());
create policy master_items_insert on public.master_items for insert to authenticated
  with check (app.has_permission('masters', 'add'));
create policy master_items_update on public.master_items for update to authenticated
  using (app.has_permission('masters', 'edit')) with check (app.has_permission('masters', 'edit'));

-- ---- settings: read by users/roles administrators; writes are server-only in Week 1 --------------
create policy settings_select on public.settings for select to authenticated
  using (app.has_permission('settings_users', 'view') or app.has_permission('settings_roles', 'view'));

-- ---- audit log: read-only for the audit permission; inserts are server-only; nobody mutates ------
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (app.has_permission('settings_audit_log', 'view'));
