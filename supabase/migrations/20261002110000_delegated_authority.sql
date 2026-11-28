-- SIGNATURE · Milestone 3 · Migration 8 — "cannot grant what you do not hold" (delegated authority).
-- Closes the Milestone-2 concern: a non-Super-Admin with settings_roles / settings_users rights could
-- previously grant ANY permission, widen scopes, or assign more powerful roles. Enforced here in the
-- database (the server and UI are not trusted). The protected system role (Super Admin) is the trusted exception.
-- NOTE: M2 migrations are never edited; functions/policies are replaced here.

create function app.scope_rank(p_scope text) returns integer
language sql immutable set search_path = ''
as $$ select case p_scope when 'all' then 3 when 'self_downline' then 2 when 'own' then 1 else 0 end $$;

-- A role's PANEL (admin / advisor / customer / investor) is a privilege boundary: a caller may use
-- their own panel; callers in the admin panel may also use the non-admin panels. A non-admin-panel
-- caller can never create/edit/assign an admin-panel role.
create function app.panel_allowed(p_panel text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_super_admin() or (
    app.is_active() and exists (
      select 1 from public.users u join public.roles r on r.id = u.role_id
      where u.id = auth.uid() and (r.panel = p_panel or r.panel = 'admin')
    )
  )
$$;

-- Would granting this grid + these special actions stay within the caller's own authority?
-- p_grid: jsonb array of {module_key, can_view, can_add, can_edit, can_delete, data_scope}.
create function app.grid_within_authority(p_grid jsonb, p_actions text[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_super_admin() or (
    app.is_active()
    and not exists (
      select 1 from jsonb_array_elements(p_grid) e
      where (coalesce((e ->> 'can_view')::boolean, false)   and not app.has_permission(e ->> 'module_key', 'view'))
         or (coalesce((e ->> 'can_add')::boolean, false)    and not app.has_permission(e ->> 'module_key', 'add'))
         or (coalesce((e ->> 'can_edit')::boolean, false)   and not app.has_permission(e ->> 'module_key', 'edit'))
         or (coalesce((e ->> 'can_delete')::boolean, false) and not app.has_permission(e ->> 'module_key', 'delete'))
         or (coalesce((e ->> 'can_view')::boolean, false)
             and app.scope_rank(coalesce(e ->> 'data_scope', 'all')) > app.scope_rank(app.data_scope(e ->> 'module_key')))
    )
    and not exists (
      select 1 from unnest(coalesce(p_actions, '{}'::text[])) a where not app.has_action(a)
    )
  )
$$;

-- Do the role's CURRENT stored grants all lie within the caller's authority?
create function app.role_grants_within_authority(p_role_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_super_admin() or (
    app.is_active()
    and not exists (
      select 1 from public.role_permissions rp
      where rp.role_id = p_role_id
        and ((rp.can_view   and not app.has_permission(rp.module_key, 'view'))
          or (rp.can_add    and not app.has_permission(rp.module_key, 'add'))
          or (rp.can_edit   and not app.has_permission(rp.module_key, 'edit'))
          or (rp.can_delete and not app.has_permission(rp.module_key, 'delete'))
          or (rp.can_view and app.scope_rank(rp.data_scope) > app.scope_rank(app.data_scope(rp.module_key))))
    )
    and not exists (
      select 1 from public.role_action_grants g where g.role_id = p_role_id and not app.has_action(g.action_key)
    )
  )
$$;

-- May the caller edit / delete this role? Never the system role; never a role in a higher panel or
-- holding more than the caller does (prevents a lower admin stripping or reshaping a stronger role).
create function app.can_manage_role(p_role_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.roles r
    where r.id = p_role_id and not r.is_system and app.panel_allowed(r.panel)
      and app.role_grants_within_authority(r.id)
  )
$$;

-- May the caller assign this role to a user? Super Admin: any role. Others: not the system role, and
-- only roles inside their own authority (panel + grants).
create function app.can_assign_role(p_role_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_super_admin() or exists (
    select 1 from public.roles r
    where r.id = p_role_id and not r.is_system and app.panel_allowed(r.panel)
      and app.role_grants_within_authority(r.id)
  )
$$;

create function app.user_is_super_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.users u join public.roles r on r.id = u.role_id
    where u.id = p_user and u.status = 'active' and r.is_system and r.is_active
  )
$$;

-- ---- atomic permission save, now with the escalation rule --------------------------------------
create or replace function app.replace_role_permissions(p_role_id uuid, p_grid jsonb, p_actions text[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_system boolean;
begin
  if not app.has_permission('settings_roles', 'edit') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to edit role permissions' using errcode = '42501';
  end if;
  if p_grid is null or jsonb_typeof(p_grid) <> 'array' then
    raise exception 'SIGNATURE_INVALID: p_grid must be a JSON array' using errcode = '22023';
  end if;

  select r.is_system into v_system from public.roles r where r.id = p_role_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: role does not exist' using errcode = 'P0002';
  end if;
  if v_system then
    raise exception 'SIGNATURE_FORBIDDEN: the Super Admin role has implicit full access and cannot be edited'
      using errcode = '42501';
  end if;

  if not app.is_super_admin() then
    if not app.can_manage_role(p_role_id) then
      raise exception 'SIGNATURE_FORBIDDEN: this role is outside your authority' using errcode = '42501';
    end if;
    if not app.grid_within_authority(p_grid, p_actions) then
      raise exception 'SIGNATURE_FORBIDDEN: you cannot grant permissions, data scope or actions you do not hold'
        using errcode = '42501';
    end if;
  end if;

  delete from public.role_permissions where role_id = p_role_id;
  insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
  select p_role_id,
         e ->> 'module_key',
         coalesce((e ->> 'can_view')::boolean, false),
         coalesce((e ->> 'can_add')::boolean, false),
         coalesce((e ->> 'can_edit')::boolean, false),
         coalesce((e ->> 'can_delete')::boolean, false),
         coalesce(e ->> 'data_scope', 'all')
  from jsonb_array_elements(p_grid) as e;

  delete from public.role_action_grants where role_id = p_role_id;
  insert into public.role_action_grants (role_id, action_key)
  select distinct p_role_id, a from unnest(coalesce(p_actions, '{}'::text[])) as a;
end;
$$;

-- ---- users guard, v2 (replaces M2 body; same trigger) -----------------------------------------
create or replace function app.users_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_new_system boolean;
  v_old_system boolean;
  v_caller_is_super boolean := false;
begin
  if new.status = 'inactive' then
    if tg_op = 'INSERT' or old.status = 'active' then
      new.deactivated_at := now();
      new.deactivated_by := coalesce(v_caller, new.deactivated_by);
    else
      new.deactivated_at := old.deactivated_at;
      new.deactivated_by := old.deactivated_by;
    end if;
  else
    new.deactivated_at := null;
    new.deactivated_by := null;
  end if;

  if v_caller is null then
    return new;  -- service role / migrations / seeds
  end if;

  v_caller_is_super := app.is_super_admin();
  select r.is_system into v_new_system from public.roles r where r.id = new.role_id;

  if coalesce(v_new_system, false) and not v_caller_is_super
     and (tg_op = 'INSERT' or new.role_id is distinct from old.role_id) then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can assign the Super Admin role'
      using errcode = '42501';
  end if;

  -- Delegated admins may only assign roles inside their own authority.
  if not v_caller_is_super and (tg_op = 'INSERT' or new.role_id is distinct from old.role_id)
     and not app.can_assign_role(new.role_id) then
    raise exception 'SIGNATURE_FORBIDDEN: that role is outside your authority' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.failed_login_count <> 0 or new.locked_until is not null or new.last_login_at is not null
       or new.password_changed_at is not null or new.must_change_password is not true then
      raise exception 'SIGNATURE_FORBIDDEN: login-safety columns are server-managed' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Only a Super Admin may modify a Super Admin account.
  select r.is_system into v_old_system from public.roles r where r.id = old.role_id;
  if coalesce(v_old_system, false) and not v_caller_is_super then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can modify a Super Admin account' using errcode = '42501';
  end if;

  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.failed_login_count is distinct from old.failed_login_count
     or new.last_failed_login_at is distinct from old.last_failed_login_at
     or new.locked_until is distinct from old.locked_until
     or new.last_login_at is distinct from old.last_login_at
     or new.password_changed_at is distinct from old.password_changed_at
     or new.must_change_password is distinct from old.must_change_password then
    raise exception 'SIGNATURE_FORBIDDEN: login-safety columns are server-managed' using errcode = '42501';
  end if;

  if new.id = v_caller and (new.role_id is distinct from old.role_id or new.status is distinct from old.status) then
    raise exception 'SIGNATURE_FORBIDDEN: you cannot change your own role or status' using errcode = '42501';
  end if;

  return new;
end;
$$;

-- ---- policies: role writes now respect panel + authority; roles are listable for user admins ----
drop policy roles_select on public.roles;
create policy roles_select on public.roles for select to authenticated
  using (
    app.is_active() and (
      id = (select role_id from app.current_user_row())
      or app.has_permission('settings_roles', 'view')
      or app.has_permission('settings_users', 'view')
    )
  );

drop policy roles_insert on public.roles;
create policy roles_insert on public.roles for insert to authenticated
  with check (app.has_permission('settings_roles', 'add') and not is_system and app.panel_allowed(panel));

drop policy roles_update on public.roles;
create policy roles_update on public.roles for update to authenticated
  using (app.has_permission('settings_roles', 'edit') and app.can_manage_role(id))
  with check (app.has_permission('settings_roles', 'edit') and not is_system and app.panel_allowed(panel));

drop policy roles_delete on public.roles;
create policy roles_delete on public.roles for delete to authenticated
  using (app.has_permission('settings_roles', 'delete') and app.can_manage_role(id));

-- ---- execution rights ---------------------------------------------------------------------------
revoke all on function app.scope_rank(text) from public;
revoke all on function app.panel_allowed(text) from public;
revoke all on function app.grid_within_authority(jsonb, text[]) from public;
revoke all on function app.role_grants_within_authority(uuid) from public;
revoke all on function app.can_manage_role(uuid) from public;
revoke all on function app.can_assign_role(uuid) from public;
revoke all on function app.user_is_super_admin(uuid) from public;
grant execute on function app.scope_rank(text) to authenticated, service_role;
grant execute on function app.panel_allowed(text) to authenticated, service_role;
grant execute on function app.grid_within_authority(jsonb, text[]) to authenticated, service_role;
grant execute on function app.role_grants_within_authority(uuid) to authenticated, service_role;
grant execute on function app.can_manage_role(uuid) to authenticated, service_role;
grant execute on function app.can_assign_role(uuid) to authenticated, service_role;
grant execute on function app.user_is_super_admin(uuid) to service_role;
