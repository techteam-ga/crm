-- SIGNATURE · Week 1 · Migration 2/7 — dynamic permission model (D-1, D-2, D-4).
-- Refs: FR-ROL-001..005, FR-SET-005; SRS Table 9 / Table 20.
-- RLS is enabled here (default deny). Policies are created in migration 7, after the helper
-- functions they call exist.

-- Registry of permissionable modules. `released` = module has shipped; only released modules
-- appear in the permission grid / sidebar. `srs_refs` keeps traceability to SRS requirement IDs.
create table public.permission_modules (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  label       text not null,
  sort_order  integer not null default 0,
  released    boolean not null default false,
  srs_refs    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Registry of special actions that CRUD cannot express (Approve, Verify, ...). D-1.
create table public.permission_actions (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  module_key  text not null references public.permission_modules (key) on delete restrict,
  label       text not null,
  srs_refs    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index permission_actions_module_idx on public.permission_actions (module_key);

-- Dynamic roles (FR-ROL-001). `panel` picks the application shell/menu family (D-2).
-- `is_system` marks the protected Super Admin role (D-3). No authorization code branches on
-- role NAMES; the is_system flag is the one bootstrap mechanism (see supabase/README.md).
create table public.roles (
  id           uuid primary key default gen_random_uuid(),
  name         extensions.citext not null unique check (length(btrim(name::text)) between 2 and 60),
  description  text,
  panel        text not null check (panel in ('admin', 'advisor', 'customer', 'investor')),
  is_system    boolean not null default false,
  is_active    boolean not null default true,
  created_by   uuid,  -- FK to users added in migration 3 (users is created after roles)
  updated_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (not is_system or is_active)
);
-- At most one protected system role.
create unique index roles_single_system_idx on public.roles (is_system) where is_system;

-- Module x View/Add/Edit/Delete + data scope (FR-ROL-002, FR-ROL-003).
-- data_scope values: all | own | self_downline. Resolving own/downline for associate data needs
-- the hierarchy (Week 4) — Week 1 stores the value and exposes app.data_scope() only.
create table public.role_permissions (
  role_id     uuid not null references public.roles (id) on delete restrict,
  module_key  text not null references public.permission_modules (key) on delete restrict,
  can_view    boolean not null default false,
  can_add     boolean not null default false,
  can_edit    boolean not null default false,
  can_delete  boolean not null default false,
  data_scope  text not null default 'all' check (data_scope in ('all', 'own', 'self_downline')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (role_id, module_key),
  -- add / edit / delete imply view
  check (can_view or not (can_add or can_edit or can_delete))
);
create index role_permissions_module_idx on public.role_permissions (module_key);

create table public.role_action_grants (
  role_id     uuid not null references public.roles (id) on delete restrict,
  action_key  text not null references public.permission_actions (key) on delete restrict,
  created_at  timestamptz not null default now(),
  primary key (role_id, action_key)
);
create index role_action_grants_action_idx on public.role_action_grants (action_key);

create trigger permission_modules_touch before update on public.permission_modules
  for each row execute function app.touch_updated_at();
create trigger permission_actions_touch before update on public.permission_actions
  for each row execute function app.touch_updated_at();
create trigger roles_touch before update on public.roles
  for each row execute function app.touch_updated_at();
create trigger roles_stamp before insert or update on public.roles
  for each row execute function app.stamp_actor();
create trigger role_permissions_touch before update on public.role_permissions
  for each row execute function app.touch_updated_at();

-- D-3: the protected system role cannot be deleted, demoted, re-paneled, and its (implicit) grants
-- cannot be stored or edited — for ANY caller, including the service role.
create function app.guard_system_role() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.is_system then
    raise exception 'SIGNATURE_SYSTEM_ROLE: the Super Admin role cannot be deleted' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.is_system
     and (new.is_system is distinct from old.is_system or new.panel is distinct from old.panel
          or new.is_active is distinct from old.is_active) then
    raise exception 'SIGNATURE_SYSTEM_ROLE: the Super Admin role cannot be changed this way' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and not old.is_system and new.is_system then
    raise exception 'SIGNATURE_SYSTEM_ROLE: a role cannot be promoted to a system role' using errcode = '42501';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create function app.guard_system_role_grants() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role uuid := coalesce(new.role_id, old.role_id);
begin
  if exists (select 1 from public.roles r where r.id = v_role and r.is_system) then
    raise exception 'SIGNATURE_SYSTEM_ROLE: the Super Admin role has implicit full access; grants are not stored'
      using errcode = '42501';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create trigger roles_system_guard before update or delete on public.roles
  for each row execute function app.guard_system_role();
create trigger role_permissions_system_guard before insert or update or delete on public.role_permissions
  for each row execute function app.guard_system_role_grants();
create trigger role_action_grants_system_guard before insert or update or delete on public.role_action_grants
  for each row execute function app.guard_system_role_grants();

alter table public.permission_modules enable row level security;
alter table public.permission_actions enable row level security;
alter table public.roles              enable row level security;
alter table public.role_permissions   enable row level security;
alter table public.role_action_grants enable row level security;
