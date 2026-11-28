-- SIGNATURE · Week 1 · Migration 6/7 — authorization helper functions (schema `app`).
-- Refs: FR-ROL-002/003, SEC-03, SEC-04. All SECURITY DEFINER + pinned search_path so RLS policies
-- can call them without recursion. Nothing here branches on a role NAME; the only special case is
-- roles.is_system (the protected Super Admin role — the documented bootstrap mechanism).

create function app.current_user_row() returns public.users
language sql stable security definer set search_path = ''
as $$ select u.* from public.users u where u.id = auth.uid() $$;

-- Caller is an existing, active user, not currently locked, with an active role.
create function app.is_active() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.users u join public.roles r on r.id = u.role_id
    where u.id = auth.uid()
      and u.status = 'active'
      and r.is_active
      and (u.locked_until is null or u.locked_until <= now())
  )
$$;

-- Caller holds the protected system role (implicit full access; its grants are not stored).
create function app.is_super_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.is_active() and exists (
    select 1
    from public.users u join public.roles r on r.id = u.role_id
    where u.id = auth.uid() and r.is_system
  )
$$;

-- p_action: view | add | edit | delete
create function app.has_permission(p_module text, p_action text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when p_action is null or p_action not in ('view', 'add', 'edit', 'delete') then false
    when not app.is_active() then false
    when app.is_super_admin() then exists (select 1 from public.permission_modules m where m.key = p_module)
    else exists (
      select 1
      from public.users u
      join public.role_permissions rp on rp.role_id = u.role_id
      where u.id = auth.uid()
        and rp.module_key = p_module
        and case p_action
              when 'view' then rp.can_view
              when 'add' then rp.can_add
              when 'edit' then rp.can_edit
              else rp.can_delete
            end
    )
  end
$$;

-- Data scope for a module: all | own | self_downline, or NULL when the caller cannot view it.
create function app.data_scope(p_module text) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when not app.is_active() then null
    when app.is_super_admin() then 'all'
    else (
      select rp.data_scope
      from public.users u
      join public.role_permissions rp on rp.role_id = u.role_id
      where u.id = auth.uid() and rp.module_key = p_module and rp.can_view
    )
  end
$$;

create function app.has_action(p_action text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when not app.is_active() then false
    when app.is_super_admin() then exists (select 1 from public.permission_actions a where a.key = p_action)
    else exists (
      select 1
      from public.users u
      join public.role_action_grants g on g.role_id = u.role_id
      where u.id = auth.uid() and g.action_key = p_action
    )
  end
$$;

-- RLS template for owner-scoped business tables (Weeks 2+): may the caller see a row owned by
-- p_owner_user_id in module p_module?  all -> yes; own -> only their own rows;
-- self_downline -> FAIL CLOSED (denied) until the associate hierarchy exists in Week 4, when a
-- new migration replaces this function. FR-ROL-003 is foundation only in Week 1.
create function app.row_in_scope(p_module text, p_owner_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope(p_module)
    when 'all' then true
    when 'own' then p_owner_user_id is not null and p_owner_user_id = auth.uid()
    else false
  end
$$;

-- Atomic save of a role's permission grid + special-action grants (the ONLY write path for
-- role_permissions / role_action_grants for end users). p_grid: jsonb array of
-- {module_key, can_view, can_add, can_edit, can_delete, data_scope}.
create function app.replace_role_permissions(p_role_id uuid, p_grid jsonb, p_actions text[])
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

-- Execution: signed-in users and the service role only (never anon / PUBLIC).
revoke all on function app.current_user_row() from public;
revoke all on function app.is_active() from public;
revoke all on function app.is_super_admin() from public;
revoke all on function app.has_permission(text, text) from public;
revoke all on function app.data_scope(text) from public;
revoke all on function app.has_action(text) from public;
revoke all on function app.row_in_scope(text, uuid) from public;
revoke all on function app.replace_role_permissions(uuid, jsonb, text[]) from public;
grant execute on function app.current_user_row() to authenticated, service_role;
grant execute on function app.is_active() to authenticated, service_role;
grant execute on function app.is_super_admin() to authenticated, service_role;
grant execute on function app.has_permission(text, text) to authenticated, service_role;
grant execute on function app.data_scope(text) to authenticated, service_role;
grant execute on function app.has_action(text) to authenticated, service_role;
grant execute on function app.row_in_scope(text, uuid) to authenticated, service_role;
grant execute on function app.replace_role_permissions(uuid, jsonb, text[]) to authenticated, service_role;
