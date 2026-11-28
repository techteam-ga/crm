-- SIGNATURE · Milestone 3 · Migration 9 — authentication state, audit events, security settings.
-- Refs: FR-AUT-001..007. The Next.js server calls these through supabase-js `.rpc()`:
--   * rpc_auth_*            -> SERVICE ROLE ONLY (never executable by anon/authenticated)
--   * rpc_set_user_status,
--     rpc_update_security_settings, rpc_replace_role_permissions,
--     rpc_assignable_roles  -> signed-in users; each re-checks permissions itself
-- Lockout counting, lock expiry and the matching audit rows happen in ONE transaction under a row lock,
-- so concurrent attempts cannot race past the threshold. Credentials never reach the database.

-- ---- audit writer (explicit events) -------------------------------------------------------------
-- Frozen event names (Milestone 3 decision 4). Not executable by end users: only the definer RPCs below
-- and the service role may append.
create function app.write_audit(
  p_action text, p_actor uuid, p_login text, p_outcome text,
  p_entity_type text, p_entity_id text, p_meta jsonb, p_ip inet, p_ua text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_action not in (
    'auth.login_success', 'auth.login_failed', 'auth.logout', 'auth.password_changed', 'auth.password_reset',
    'auth.account_locked', 'auth.account_unlocked', 'auth.session_expired',
    'users.deactivated', 'users.reactivated'
  ) then
    raise exception 'SIGNATURE_INVALID: unsupported audit action %', p_action using errcode = '22023';
  end if;
  if p_outcome not in ('success', 'failure') then
    raise exception 'SIGNATURE_INVALID: bad audit outcome' using errcode = '22023';
  end if;
  -- Defence in depth: refuse metadata that looks like it carries a credential.
  if p_meta is not null and p_meta::text ~* '"[^"]*(password|passwd|pwd|token|secret|api_?key)[^"]*"\s*:' then
    raise exception 'SIGNATURE_INVALID: audit metadata must not contain credentials' using errcode = '22023';
  end if;

  insert into public.audit_logs (actor_id, actor_login, action, entity_type, entity_id, outcome, after, ip, user_agent)
  values (
    p_actor,
    nullif(left(regexp_replace(coalesce(p_login, ''), '[^A-Za-z0-9._@-]', '', 'g'), 64), ''),
    p_action, p_entity_type, p_entity_id, p_outcome, p_meta, p_ip, left(p_ua, 200)
  );
end;
$$;

create function app.setting_int(p_key text) returns integer
language plpgsql stable security definer set search_path = ''
as $$
declare v integer;
begin
  select (s.value #>> '{}')::integer into v from public.settings s where s.key = p_key;
  if v is null then
    raise exception 'SIGNATURE_CONFIG: required setting % is missing', p_key using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- ---- login ----------------------------------------------------------------------------------------
-- Resolves a typed User ID for the login flow. Service role only; the HTTP layer never reveals the result.
create function public.rpc_auth_login_precheck(p_user_id text)
returns table (user_uuid uuid, status text, role_active boolean, locked boolean)
language sql stable security definer set search_path = ''
as $$
  select u.id, u.status, r.is_active, (u.locked_until is not null and u.locked_until > now())
  from public.users u join public.roles r on r.id = u.role_id
  where u.user_id = lower(btrim(p_user_id))::extensions.citext
$$;

-- Records a failed attempt. p_reason: bad_password | locked | inactive | role_inactive | unknown_user.
-- Counts toward the lock only for an ACTIVE, currently-unlocked user with a wrong password.
create function public.rpc_auth_record_failure(
  p_user_uuid uuid, p_login text, p_reason text, p_ip inet, p_ua text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u public.users;
  v_threshold integer := app.setting_int('security.max_failed_logins');
  v_lock_min  integer := app.setting_int('security.lockout_minutes');
  v_count integer := 0;
  v_locked boolean := false;
  v_unlocked boolean := false;
  v_is_locked_now boolean;
begin
  select * into u from public.users where id = p_user_uuid for update;
  if not found then
    perform app.write_audit('auth.login_failed', null, p_login, 'failure', 'users', null,
                            jsonb_build_object('reason', 'unknown_user'), p_ip, p_ua);
    return jsonb_build_object('known', false);
  end if;

  if u.locked_until is not null and u.locked_until <= now() then   -- stale lock: expire it
    v_unlocked := true;
    u.failed_login_count := 0;
    u.locked_until := null;
  end if;
  v_is_locked_now := u.locked_until is not null and u.locked_until > now();
  v_count := u.failed_login_count;

  if p_reason = 'bad_password' and u.status = 'active' and not v_is_locked_now then
    v_count := v_count + 1;
    if v_count >= v_threshold then
      u.locked_until := now() + make_interval(mins => v_lock_min);
      v_locked := true;
    end if;
    update public.users set failed_login_count = v_count, last_failed_login_at = now(), locked_until = u.locked_until
    where id = u.id;
  elsif v_unlocked then
    update public.users set failed_login_count = 0, locked_until = null where id = u.id;
  end if;

  if v_unlocked then
    perform app.write_audit('auth.account_unlocked', u.id, u.user_id::text, 'success', 'users', u.id::text,
                            jsonb_build_object('reason', 'lock_expired'), p_ip, p_ua);
  end if;
  perform app.write_audit('auth.login_failed', u.id, u.user_id::text, 'failure', 'users', u.id::text,
                          jsonb_build_object('reason', p_reason, 'failed_count', v_count), p_ip, p_ua);
  if v_locked then
    perform app.write_audit('auth.account_locked', u.id, u.user_id::text, 'success', 'users', u.id::text,
                            jsonb_build_object('failed_count', v_count, 'lockout_minutes', v_lock_min), p_ip, p_ua);
  end if;
  return jsonb_build_object('known', true, 'failed_count', v_count, 'locked', v_locked);
end;
$$;

-- Called AFTER Supabase Auth accepted the password. Re-validates the account under a row lock and, if
-- everything holds, resets the counters and records auth.login_success.
create function public.rpc_auth_record_success(p_user_uuid uuid, p_ip inet, p_ua text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u public.users;
  r public.roles;
  v_unlocked boolean := false;
  v_reason text;
begin
  select * into u from public.users where id = p_user_uuid for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_user');
  end if;
  select * into r from public.roles where id = u.role_id;

  if u.locked_until is not null and u.locked_until <= now() then
    v_unlocked := true;
    u.locked_until := null;
    u.failed_login_count := 0;
  end if;

  v_reason := case
    when u.status <> 'active' then 'inactive'
    when not r.is_active then 'role_inactive'
    when u.locked_until is not null and u.locked_until > now() then 'locked'
  end;

  if v_reason is not null then
    if v_unlocked then
      update public.users set failed_login_count = 0, locked_until = null where id = u.id;
      perform app.write_audit('auth.account_unlocked', u.id, u.user_id::text, 'success', 'users', u.id::text,
                              jsonb_build_object('reason', 'lock_expired'), p_ip, p_ua);
    end if;
    perform app.write_audit('auth.login_failed', u.id, u.user_id::text, 'failure', 'users', u.id::text,
                            jsonb_build_object('reason', v_reason), p_ip, p_ua);
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;

  update public.users
     set failed_login_count = 0, locked_until = null, last_login_at = now()
   where id = u.id;
  if v_unlocked then
    perform app.write_audit('auth.account_unlocked', u.id, u.user_id::text, 'success', 'users', u.id::text,
                            jsonb_build_object('reason', 'lock_expired'), p_ip, p_ua);
  end if;
  perform app.write_audit('auth.login_success', u.id, u.user_id::text, 'success', 'users', u.id::text, null, p_ip, p_ua);
  return jsonb_build_object('ok', true, 'must_change_password', u.must_change_password,
                            'panel', r.panel, 'user_id', u.user_id::text);
end;
$$;

-- Generic explicit audit event (logout, session_expired, unknown-ID failures).
create function public.rpc_auth_audit_event(
  p_action text, p_actor uuid, p_login text, p_outcome text, p_meta jsonb, p_ip inet, p_ua text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_login text := p_login;
begin
  if p_actor is not null then
    select u.user_id::text into v_login from public.users u where u.id = p_actor;
  end if;
  perform app.write_audit(p_action, p_actor, v_login, p_outcome,
                          case when p_actor is not null then 'users' end, p_actor::text, p_meta, p_ip, p_ua);
end;
$$;

-- ---- password change / reset / unlock -----------------------------------------------------------
create function public.rpc_auth_complete_password_change(p_user_uuid uuid, p_ip inet, p_ua text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare u public.users;
begin
  select * into u from public.users where id = p_user_uuid for update;
  if not found or u.status <> 'active' then
    raise exception 'SIGNATURE_NOT_FOUND: user is not active' using errcode = 'P0002';
  end if;
  update public.users
     set must_change_password = false, password_changed_at = now(), failed_login_count = 0, locked_until = null
   where id = u.id;
  perform app.write_audit('auth.password_changed', u.id, u.user_id::text, 'success', 'users', u.id::text, null, p_ip, p_ua);
end;
$$;

-- Super Admin resets ANOTHER user's password (the Auth password itself is set by the server through the Auth
-- Admin API; this records the state change). The temporary password is never passed to, or stored in, the database.
create function public.rpc_auth_mark_password_reset(p_actor uuid, p_target uuid, p_ip inet, p_ua text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.users; v_was_locked boolean;
begin
  if not app.user_is_super_admin(p_actor) then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can reset passwords' using errcode = '42501';
  end if;
  if p_actor = p_target then
    raise exception 'SIGNATURE_FORBIDDEN: use Change Password for your own account' using errcode = '42501';
  end if;
  select * into t from public.users where id = p_target for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: user does not exist' using errcode = 'P0002';
  end if;
  v_was_locked := t.locked_until is not null and t.locked_until > now();
  update public.users
     set must_change_password = true, failed_login_count = 0, locked_until = null
   where id = t.id;
  perform app.write_audit('auth.password_reset', p_actor, null, 'success', 'users', t.id::text,
                          jsonb_build_object('target_user_id', t.user_id::text), p_ip, p_ua);
  if v_was_locked then
    perform app.write_audit('auth.account_unlocked', p_actor, null, 'success', 'users', t.id::text,
                            jsonb_build_object('reason', 'password_reset', 'target_user_id', t.user_id::text), p_ip, p_ua);
  end if;
end;
$$;

create function public.rpc_auth_unlock_user(p_actor uuid, p_target uuid, p_ip inet, p_ua text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare t public.users;
begin
  if not app.user_is_super_admin(p_actor) then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can unlock accounts' using errcode = '42501';
  end if;
  select * into t from public.users where id = p_target for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: user does not exist' using errcode = 'P0002';
  end if;
  if t.locked_until is null and t.failed_login_count = 0 then
    return false;
  end if;
  update public.users set failed_login_count = 0, locked_until = null where id = t.id;
  perform app.write_audit('auth.account_unlocked', p_actor, null, 'success', 'users', t.id::text,
                          jsonb_build_object('reason', 'admin_unlock', 'target_user_id', t.user_id::text), p_ip, p_ua);
  return true;
end;
$$;

-- ---- user status (signed-in caller; permission re-checked here) ---------------------------------
create function public.rpc_set_user_status(p_target uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare t public.users;
begin
  if p_status not in ('active', 'inactive') then
    raise exception 'SIGNATURE_INVALID: status must be active or inactive' using errcode = '22023';
  end if;
  if not app.has_permission('settings_users', 'edit') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to change user status' using errcode = '42501';
  end if;
  select * into t from public.users where id = p_target for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: user does not exist' using errcode = 'P0002';
  end if;
  if t.status = p_status then
    return;
  end if;
  -- Guards (own-status, Super Admin protection, last-Super-Admin) fire in the users triggers.
  update public.users set status = p_status where id = t.id;
  perform app.write_audit(case p_status when 'inactive' then 'users.deactivated' else 'users.reactivated' end,
                          auth.uid(), null, 'success', 'users', t.id::text,
                          jsonb_build_object('target_user_id', t.user_id::text), null, null);
end;
$$;

create function public.rpc_assignable_roles() returns table (id uuid, name text, panel text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (app.has_permission('settings_users', 'add') or app.has_permission('settings_users', 'edit')) then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to list assignable roles' using errcode = '42501';
  end if;
  return query
    select r.id, r.name::text, r.panel from public.roles r
    where r.is_active and app.can_assign_role(r.id) order by r.name::text;
end;
$$;

create function public.rpc_replace_role_permissions(p_role_id uuid, p_grid jsonb, p_actions text[]) returns void
language sql security definer set search_path = ''
as $$ select app.replace_role_permissions(p_role_id, p_grid, p_actions) $$;

-- ---- security settings (FR-AUT-005/006; Milestone 3 decision 5) ---------------------------------
-- Ranges are TECHNICAL guard rails, not client business rules. min length cannot go below the SRS minimum (8).
create function public.rpc_update_security_settings(
  p_session_timeout_minutes integer, p_max_failed_logins integer, p_lockout_minutes integer,
  p_password_min_length integer, p_lockout_confirmed boolean default false
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not app.has_permission('settings_security', 'edit') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to change security settings' using errcode = '42501';
  end if;
  if p_session_timeout_minutes is null or p_session_timeout_minutes not between 5 and 480 then
    raise exception 'SIGNATURE_INVALID: inactivity timeout must be 5-480 minutes' using errcode = '22023';
  end if;
  if p_max_failed_logins is null or p_max_failed_logins not between 3 and 20 then
    raise exception 'SIGNATURE_INVALID: failed login attempts must be 3-20' using errcode = '22023';
  end if;
  if p_lockout_minutes is null or p_lockout_minutes not between 1 and 1440 then
    raise exception 'SIGNATURE_INVALID: lockout duration must be 1-1440 minutes' using errcode = '22023';
  end if;
  if p_password_min_length is null or p_password_min_length not between 8 and 64 then
    raise exception 'SIGNATURE_INVALID: minimum password length must be 8-64' using errcode = '22023';
  end if;

  update public.settings set value = to_jsonb(p_session_timeout_minutes) where key = 'security.session_timeout_minutes';
  update public.settings set value = to_jsonb(p_max_failed_logins)       where key = 'security.max_failed_logins';
  update public.settings set value = to_jsonb(p_lockout_minutes),
         is_placeholder = case when coalesce(p_lockout_confirmed, false) then false else is_placeholder end
   where key = 'security.lockout_minutes';
  update public.settings set value = to_jsonb(p_password_min_length)     where key = 'security.password_min_length';
end;
$$;

-- Security settings page readers (in addition to the M2 readers).
drop policy settings_select on public.settings;
create policy settings_select on public.settings for select to authenticated
  using (
    app.has_permission('settings_users', 'view') or app.has_permission('settings_roles', 'view')
    or app.has_permission('settings_security', 'view')
  );

-- ---- execution rights ---------------------------------------------------------------------------
revoke all on function app.write_audit(text, uuid, text, text, text, text, jsonb, inet, text) from public;
revoke all on function app.setting_int(text) from public;
grant execute on function app.write_audit(text, uuid, text, text, text, text, jsonb, inet, text) to service_role;
grant execute on function app.setting_int(text) to service_role;

revoke all on function public.rpc_auth_login_precheck(text) from public;
revoke all on function public.rpc_auth_record_failure(uuid, text, text, inet, text) from public;
revoke all on function public.rpc_auth_record_success(uuid, inet, text) from public;
revoke all on function public.rpc_auth_audit_event(text, uuid, text, text, jsonb, inet, text) from public;
revoke all on function public.rpc_auth_complete_password_change(uuid, inet, text) from public;
revoke all on function public.rpc_auth_mark_password_reset(uuid, uuid, inet, text) from public;
revoke all on function public.rpc_auth_unlock_user(uuid, uuid, inet, text) from public;
grant execute on function public.rpc_auth_login_precheck(text) to service_role;
grant execute on function public.rpc_auth_record_failure(uuid, text, text, inet, text) to service_role;
grant execute on function public.rpc_auth_record_success(uuid, inet, text) to service_role;
grant execute on function public.rpc_auth_audit_event(text, uuid, text, text, jsonb, inet, text) to service_role;
grant execute on function public.rpc_auth_complete_password_change(uuid, inet, text) to service_role;
grant execute on function public.rpc_auth_mark_password_reset(uuid, uuid, inet, text) to service_role;
grant execute on function public.rpc_auth_unlock_user(uuid, uuid, inet, text) to service_role;

revoke all on function public.rpc_set_user_status(uuid, text) from public;
revoke all on function public.rpc_assignable_roles() from public;
revoke all on function public.rpc_replace_role_permissions(uuid, jsonb, text[]) from public;
revoke all on function public.rpc_update_security_settings(integer, integer, integer, integer, boolean) from public;
grant execute on function public.rpc_set_user_status(uuid, text) to authenticated, service_role;
grant execute on function public.rpc_assignable_roles() to authenticated, service_role;
grant execute on function public.rpc_replace_role_permissions(uuid, jsonb, text[]) to authenticated, service_role;
grant execute on function public.rpc_update_security_settings(integer, integer, integer, integer, boolean) to authenticated, service_role;
