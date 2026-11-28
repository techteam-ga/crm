-- SIGNATURE · Week 1 · Migration 3/7 — application user profile linked to Supabase Auth.
-- Refs: FR-AUT-001..006, FR-ROL-005; SRS Table 10, Table 20.
-- Authentication (password hashes, sessions) is owned by Supabase Auth. public.users holds the
-- profile, access link and login-safety state only. Intentionally NO email/phone column
-- (Open Item 13) and NO pending-approval status (Open Item 12 / FR-AUT-008 is blocked).

create table public.users (
  id                    uuid primary key references auth.users (id) on delete restrict,
  user_id               extensions.citext not null unique
                          check (user_id::text ~ '^[a-z0-9._-]{4,32}$'),
  full_name             text not null check (length(btrim(full_name)) > 0),
  role_id               uuid not null references public.roles (id) on delete restrict,
  status                text not null default 'active' check (status in ('active', 'inactive')),
  must_change_password  boolean not null default true,
  failed_login_count    integer not null default 0 check (failed_login_count >= 0),
  last_failed_login_at  timestamptz,
  locked_until          timestamptz,
  last_login_at         timestamptz,
  password_changed_at   timestamptz,
  deactivated_at        timestamptz,
  deactivated_by        uuid references public.users (id) on delete restrict,
  created_by            uuid references public.users (id) on delete restrict,
  updated_by            uuid references public.users (id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index users_role_idx on public.users (role_id);
create index users_status_idx on public.users (status);

alter table public.roles
  add constraint roles_created_by_fk foreign key (created_by) references public.users (id) on delete restrict,
  add constraint roles_updated_by_fk foreign key (updated_by) references public.users (id) on delete restrict;

-- Maintains deactivation columns and (for requests made with a user JWT) protects the
-- server-managed login-safety columns and privilege boundaries.
create function app.users_guard() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := auth.uid();
  v_new_system boolean;
  v_caller_is_super boolean := false;
begin
  -- deactivation bookkeeping (all callers)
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

  -- Service role / migrations / seeds have no JWT subject: nothing further to restrict here.
  if v_caller is null then
    return new;
  end if;

  select exists (
    select 1 from public.users u join public.roles r on r.id = u.role_id
    where u.id = v_caller and u.status = 'active' and r.is_system and r.is_active
  ) into v_caller_is_super;

  select r.is_system into v_new_system from public.roles r where r.id = new.role_id;

  -- Only a Super Admin may assign the protected role (privilege-escalation guard).
  if coalesce(v_new_system, false) and not v_caller_is_super
     and (tg_op = 'INSERT' or new.role_id is distinct from old.role_id) then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can assign the Super Admin role'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.failed_login_count <> 0 or new.locked_until is not null or new.last_login_at is not null
       or new.password_changed_at is not null or new.must_change_password is not true then
      raise exception 'SIGNATURE_FORBIDDEN: login-safety columns are server-managed'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE via user JWT: login-safety columns and identity are server-managed.
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.failed_login_count is distinct from old.failed_login_count
     or new.last_failed_login_at is distinct from old.last_failed_login_at
     or new.locked_until is distinct from old.locked_until
     or new.last_login_at is distinct from old.last_login_at
     or new.password_changed_at is distinct from old.password_changed_at
     or new.must_change_password is distinct from old.must_change_password then
    raise exception 'SIGNATURE_FORBIDDEN: login-safety columns are server-managed'
      using errcode = '42501';
  end if;

  -- Nobody changes their own role or status through the JWT path (no self-escalation,
  -- and a Super Admin cannot deactivate themself — D-3).
  if new.id = v_caller and (new.role_id is distinct from old.role_id or new.status is distinct from old.status) then
    raise exception 'SIGNATURE_FORBIDDEN: you cannot change your own role or status'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- D-3: the system can never be left without an active Super Admin. Runs for EVERY caller
-- (including service role); serialised with an advisory lock so two concurrent
-- transactions cannot each remove "the other" admin.
create function app.guard_last_super_admin() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_system boolean;
  v_new_system boolean;
  v_others integer;
begin
  select r.is_system into v_old_system from public.roles r where r.id = old.role_id;
  if not (old.status = 'active' and coalesce(v_old_system, false)) then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  if tg_op = 'UPDATE' then
    select r.is_system into v_new_system from public.roles r where r.id = new.role_id;
    if new.status = 'active' and coalesce(v_new_system, false) then
      return new;  -- still an active Super Admin
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('signature.super_admin_guard', 0));

  select count(*) into v_others
  from public.users u join public.roles r on r.id = u.role_id
  where r.is_system and u.status = 'active' and u.id <> old.id;

  if v_others = 0 then
    raise exception 'SIGNATURE_LAST_SUPER_ADMIN: the last active Super Admin cannot be deactivated, demoted or deleted'
      using errcode = 'P0001';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create trigger users_a_guard before insert or update on public.users
  for each row execute function app.users_guard();
create trigger users_b_last_super_admin before update or delete on public.users
  for each row execute function app.guard_last_super_admin();
create trigger users_touch before update on public.users
  for each row execute function app.touch_updated_at();
create trigger users_stamp before insert or update on public.users
  for each row execute function app.stamp_actor();

alter table public.users enable row level security;
