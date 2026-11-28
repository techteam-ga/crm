-- SIGNATURE · Week 4 / Milestone 4A — ASSOCIATE FOUNDATION (profile, Associate Code, initial rank, rank history, optional advisor-login link).
-- Refs: FR-ASC-001 (rank, Associate Code, KYC, joining date, rank history), FR-ACC-006 (GST optional for the Associate, never blocks),
--       Table 14 P22 (Associate Directory: rank, code, sponsor, status; Add · Edit · Deactivate (Delete)), Table 9 (Associates & Team),
--       Table 20 (associates · rank_history), Figure 18 (Associate 1:1 User), SEC-03/04/09; docs/WEEK_4A_ASSOCIATES.md.
--
-- MODEL: an associate is a BUSINESS PROFILE. "Property Advisor" is a login role; PA … CBP are business RANKS. A rank never grants an
-- application permission and nothing here reads a rank to decide access. A profile MAY be linked 1:1 to an existing advisor-panel user.
--
-- WHAT THIS DOES NOT DO (later milestones / open decisions — nothing below resolves them):
--   * NO sponsor, upline, downline, Sponsor Code, placement or closure table (4B; OI-8). `self_downline` resolves to SELF only here.
--   * NO public join, no self-registration, no login creation (4B-2; OI-12 / FR-AUT-008).
--   * NO commission, incentive, payout, target or promotion (4C–4G). No percentage, target or review value is read or written.
--   * NO rank change after creation: the only rank-history reason is 'initial'. Promotion / admin correction are future decisions.
--   * NO associate KYC: the document types are not defined for associates (carry-forward); customer document types are NOT reused.
--   * NO contact fields: the SRS lists none for the associate profile.
--   * NO reactivation: P22 lists Deactivate only.
--   * The Associate Code format is a DEV PLACEHOLDER (client format pending). It is NOT the Sponsor Code.
-- Additive only. Existing objects touched: ONE data row — permission_modules 'associates' becomes released. No existing function, policy,
-- table, view or grant is replaced or altered; `ranks` stays read-only (it is only referenced).

-- ---- permission module (data): release the EXISTING module; its seeded Table 9 grants are kept as they are ----------------------------
insert into public.permission_modules (key, label, sort_order, released, srs_refs)
values ('associates', 'Associates & Team', 60, true, 'FR-ASC-001..007; Table 9')
on conflict (key) do nothing;
update public.permission_modules set released = true where key = 'associates';

-- ---- Associate Code counter (DEV PLACEHOLDER numbering) --------------------------------------------------------------------------------
-- Same idea as receipt_counters: one row per series, moved forward under a row lock inside the creating transaction, so codes are unique,
-- never reused (the counter can only move forward) and concurrency safe. A failed creation rolls the counter back with it.
create table public.associate_code_counters (
  series          text primary key check (series ~ '^[a-z][a-z0-9_]*$'),
  prefix          text not null check (prefix ~ '^[A-Z][A-Z0-9-]{0,15}$'),
  pad_width       smallint not null check (pad_width between 4 and 10),
  last_seq        bigint not null default 0 check (last_seq >= 0),
  is_placeholder  boolean not null,
  description     text not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
insert into public.associate_code_counters (series, prefix, pad_width, is_placeholder, description) values
  ('default', 'DEV-ASC-', 6, true,
   'DEV PLACEHOLDER - AWAITING CLIENT CONFIRMATION. Not a final Associate Code format. Not the Sponsor Code. Changing it affects NEW associates only.')
on conflict (series) do nothing;

create function app.associate_code_counters_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: the associate code counter cannot be removed' using errcode = '42501';
  end if;
  if new.last_seq < old.last_seq or new.series is distinct from old.series then
    raise exception 'SIGNATURE_INVALID: the associate code counter can only move forward' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger associate_code_counters_guard before update or delete on public.associate_code_counters
  for each row execute function app.associate_code_counters_guard();
create trigger associate_code_counters_touch before update on public.associate_code_counters
  for each row execute function app.touch_updated_at();

-- ---- associates -------------------------------------------------------------------------------------------------------------------------
create table public.associates (
  id               uuid primary key default gen_random_uuid(),
  associate_code   extensions.citext not null unique,                        -- FR-ASC-001; server generated, immutable, case-insensitive
  code_series      text not null references public.associate_code_counters (series) on delete restrict,
  code_seq         bigint not null check (code_seq > 0),
  full_name        text not null check (full_name = btrim(full_name) and length(full_name) between 1 and 120),
  rank_id          uuid not null references public.ranks (id) on delete restrict, -- FR-ASC-001; CURRENT rank = latest history row
  joining_date     date not null,                                            -- FR-ASC-001
  gst              text check (gst is null or (gst = btrim(gst) and length(gst) between 1 and 20)), -- FR-ACC-006: optional, never blocks
  status           text not null default 'active' check (status in ('active', 'inactive')), -- P22 Deactivate; no hard delete
  deactivated_at   timestamptz,
  deactivated_by   uuid references public.users (id) on delete restrict,
  -- Optional login (Figure 18: Associate 1:1 User). Only an ACTIVE advisor-panel user; one user <-> one associate; never created here.
  user_id          uuid unique references public.users (id) on delete restrict,
  -- technical: a double submit / retry of "Add Associate" can never create a second associate
  idempotency_key  uuid not null,
  created_by       uuid not null references public.users (id) on delete restrict,
  updated_by       uuid references public.users (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (code_series, code_seq),
  check ((status = 'inactive') = (deactivated_at is not null)),
  check ((deactivated_at is null) = (deactivated_by is null))
);
create unique index associates_idempotency_idx on public.associates (created_by, idempotency_key);
create index associates_rank_idx on public.associates (rank_id);
create index associates_status_idx on public.associates (status, full_name);

-- ---- associate_rank_history (append-only) ---------------------------------------------------------------------------------------------------
-- Designed so a future promotion / correction milestone can append rows with a NEW reason value (a later migration widens the check).
-- In 4A the only row is the initial one, written in the same transaction as the associate.
create table public.associate_rank_history (
  id            uuid primary key default gen_random_uuid(),
  associate_id  uuid not null references public.associates (id) on delete restrict,
  seq           integer not null check (seq >= 1),
  from_rank_id  uuid references public.ranks (id) on delete restrict,
  to_rank_id    uuid not null references public.ranks (id) on delete restrict,
  reason        text not null check (reason in ('initial')),
  effective_at  timestamptz not null default now(),
  actor_id      uuid not null references public.users (id) on delete restrict,
  created_at    timestamptz not null default now(),
  unique (associate_id, seq),
  check ((seq = 1) = (reason = 'initial')),
  check ((reason = 'initial') = (from_rank_id is null)),
  check (from_rank_id is distinct from to_rank_id)
);
create index associate_rank_history_rank_idx on public.associate_rank_history (to_rank_id);

create function app.associate_rank_history_no_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: rank history cannot be changed or removed' using errcode = '42501';
end;
$$;
create trigger associate_rank_history_no_change before update or delete on public.associate_rank_history
  for each row execute function app.associate_rank_history_no_change();
create trigger associate_rank_history_no_truncate before truncate on public.associate_rank_history
  for each statement execute function app.associate_rank_history_no_change();

-- ---- guards on associates (every writer, including the owner / service role, except where noted) ------------------------------------------
create function app.associates_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ok    boolean;
  v_panel text;
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: associates are never deleted (use Deactivate)' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'active' or new.deactivated_at is not null then
      raise exception 'SIGNATURE_INVALID: a new associate is always active' using errcode = '22023';
    end if;
    select r.is_active into v_ok from public.ranks r where r.id = new.rank_id;
    if not coalesce(v_ok, false) then
      raise exception 'SIGNATURE_INVALID: choose an active rank' using errcode = '22023';
    end if;
  else
    -- protected fields: code, numbering, creator and request key never change; rank changes only through a future promotion path
    if new.associate_code is distinct from old.associate_code or new.code_series is distinct from old.code_series
       or new.code_seq is distinct from old.code_seq or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at or new.idempotency_key is distinct from old.idempotency_key then
      raise exception 'SIGNATURE_INVALID: the Associate Code and creation details cannot be changed' using errcode = '42501';
    end if;
    if new.rank_id is distinct from old.rank_id then
      raise exception 'SIGNATURE_INVALID: the rank cannot be changed here (rank changes are not available yet)' using errcode = '42501';
    end if;
    -- lifecycle: active -> inactive only (no reactivation); an inactive associate is frozen
    if old.status = 'inactive' then
      raise exception 'SIGNATURE_CONFLICT: this associate is inactive and cannot be changed' using errcode = '55000';
    end if;
    if new.status = 'inactive' and (new.full_name is distinct from old.full_name or new.joining_date is distinct from old.joining_date
       or new.gst is distinct from old.gst or new.user_id is distinct from old.user_id) then
      raise exception 'SIGNATURE_INVALID: deactivation cannot change other fields' using errcode = '22023';
    end if;
  end if;

  if (tg_op = 'INSERT' and new.user_id is not null) or (tg_op = 'UPDATE' and new.user_id is distinct from old.user_id) then
    if new.user_id is not null then
      select r.panel, (u.status = 'active' and r.is_active) into v_panel, v_ok
      from public.users u join public.roles r on r.id = u.role_id where u.id = new.user_id;
      if v_panel is distinct from 'advisor' then
        raise exception 'SIGNATURE_INVALID: only a user in the advisor panel can be linked to an associate' using errcode = '22023';
      end if;
      if not coalesce(v_ok, false) then
        raise exception 'SIGNATURE_INVALID: only an active user can be linked to an associate' using errcode = '22023';
      end if;
    end if;
    -- Linking decides whose own profile a login can see, so only a Super Admin (or the server) may do it (same rule as customer logins).
    if auth.uid() is not null and not app.is_super_admin() then
      raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link an associate login' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger associates_a_guard before insert or update or delete on public.associates
  for each row execute function app.associates_guard();
create function app.associates_no_truncate() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: associates are never deleted (use Deactivate)' using errcode = '42501';
end;
$$;
create trigger associates_no_truncate before truncate on public.associates
  for each statement execute function app.associates_no_truncate();
create trigger associates_touch before update on public.associates for each row execute function app.touch_updated_at();
create trigger associates_stamp before insert or update on public.associates for each row execute function app.stamp_actor();

-- Integrity at COMMIT: every associate has an initial history row, and its current rank equals the latest history row. A creation that
-- writes the associate without its history (or a later rank write without history) fails as a whole.
create function app.associate_rank_consistency() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  -- associates rows carry `id`; history rows carry `associate_id` (read through jsonb so one function serves both tables)
  v_id    uuid := coalesce((to_jsonb(new) ->> 'associate_id')::uuid, (to_jsonb(new) ->> 'id')::uuid);
  v_rank  uuid;
  v_first text;
  v_last  uuid;
begin
  select a.rank_id into v_rank from public.associates a where a.id = v_id;
  select h.reason into v_first from public.associate_rank_history h where h.associate_id = v_id and h.seq = 1;
  select h.to_rank_id into v_last from public.associate_rank_history h where h.associate_id = v_id order by h.seq desc limit 1;
  if v_first is distinct from 'initial' or v_last is distinct from v_rank then
    raise exception 'SIGNATURE_INVALID: an associate''s current rank must match its rank history' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger associates_rank_consistent after insert or update on public.associates
  deferrable initially deferred for each row execute function app.associate_rank_consistency();
create constraint trigger associate_rank_history_consistent after insert on public.associate_rank_history
  deferrable initially deferred for each row execute function app.associate_rank_consistency();

-- Audit (established row-change convention): associates.created / associates.updated (edit, deactivate, login link) with before/after;
-- associate_rank_history.created. Written in the same transaction as the change.
create trigger associates_audit after insert or update on public.associates for each row execute function app.audit_row_change('id');
create trigger associate_rank_history_audit after insert on public.associate_rank_history
  for each row execute function app.audit_row_change('id');

-- ---- scope ---------------------------------------------------------------------------------------------------------------------------------
-- 'all' sees every associate. 'own' and 'self_downline' see ONLY the associate linked to the caller's login: there is no hierarchy yet, so
-- the downline part fails closed (4B). No linked associate -> nothing.
create function app.associate_in_scope(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('associates')
    when 'all' then true
    when 'own' then p_user_id is not null and p_user_id = auth.uid()
    when 'self_downline' then p_user_id is not null and p_user_id = auth.uid()
    else false
  end
$$;

-- ---- write paths (the ONLY ones; the table has no INSERT / UPDATE / DELETE privilege for end users) ---------------------------------------
-- Add Associate: associates.add with scope 'all'. Writes the associate, its initial rank-history row and both audit rows atomically.
create function public.rpc_create_associate(
  p_full_name text, p_rank_id uuid, p_joining_date date, p_gst text, p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  a       public.associates;
  c       public.associate_code_counters;
  v_gst   text := nullif(btrim(coalesce(p_gst, '')), '');
begin
  if v_actor is null or not app.has_permission('associates', 'add') or coalesce(app.data_scope('associates'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to add associates' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023';
  end if;
  if p_full_name is null or btrim(p_full_name) = '' or length(btrim(p_full_name)) > 120 then
    raise exception 'SIGNATURE_INVALID: enter the associate''s name (at most 120 characters)' using errcode = '22023';
  end if;
  if p_joining_date is null then
    raise exception 'SIGNATURE_INVALID: enter the joining date' using errcode = '22023';
  end if;
  if v_gst is not null and length(v_gst) > 20 then
    raise exception 'SIGNATURE_INVALID: GST can have at most 20 characters' using errcode = '22023';
  end if;
  if p_rank_id is null or not exists (select 1 from public.ranks r where r.id = p_rank_id and r.is_active) then
    raise exception 'SIGNATURE_INVALID: choose an active rank' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('associate:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into a from public.associates x where x.created_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if a.full_name = btrim(p_full_name) and a.rank_id = p_rank_id and a.joining_date = p_joining_date and a.gst is not distinct from v_gst then
      return jsonb_build_object('id', a.id, 'associateCode', a.associate_code::text, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different associate' using errcode = '55000';
  end if;

  update public.associate_code_counters set last_seq = last_seq + 1 where series = 'default' returning * into c;
  if not found then
    raise exception 'SIGNATURE_INVALID: the associate code counter is missing' using errcode = '22023';
  end if;

  insert into public.associates (associate_code, code_series, code_seq, full_name, rank_id, joining_date, gst, idempotency_key, created_by)
  values (c.prefix || lpad(c.last_seq::text, c.pad_width, '0'), c.series, c.last_seq, btrim(p_full_name), p_rank_id, p_joining_date,
          v_gst, p_idempotency_key, v_actor)
  returning * into a;
  insert into public.associate_rank_history (associate_id, seq, from_rank_id, to_rank_id, reason, actor_id)
  values (a.id, 1, null, a.rank_id, 'initial', v_actor);
  return jsonb_build_object('id', a.id, 'associateCode', a.associate_code::text, 'replayed', false);
end;
$$;

-- Edit Associate: ONLY the safe profile fields (name, joining date, GST). Code, rank, status and login link have their own paths.
create function public.rpc_update_associate(p_id uuid, p_full_name text, p_joining_date date, p_gst text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a     public.associates;
  v_gst text := nullif(btrim(coalesce(p_gst, '')), '');
begin
  if auth.uid() is null or not app.has_permission('associates', 'edit') or coalesce(app.data_scope('associates'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to edit associates' using errcode = '42501';
  end if;
  if p_full_name is null or btrim(p_full_name) = '' or length(btrim(p_full_name)) > 120 then
    raise exception 'SIGNATURE_INVALID: enter the associate''s name (at most 120 characters)' using errcode = '22023';
  end if;
  if p_joining_date is null then
    raise exception 'SIGNATURE_INVALID: enter the joining date' using errcode = '22023';
  end if;
  if v_gst is not null and length(v_gst) > 20 then
    raise exception 'SIGNATURE_INVALID: GST can have at most 20 characters' using errcode = '22023';
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: associate not found' using errcode = 'P0002';
  end if;
  if a.status <> 'active' then
    raise exception 'SIGNATURE_CONFLICT: this associate is inactive and cannot be edited' using errcode = '55000';
  end if;
  update public.associates set full_name = btrim(p_full_name), joining_date = p_joining_date, gst = v_gst where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

-- Deactivate (P22 "Deactivate (Delete)"): associates.delete with scope 'all'. Never deletes; keeps the rank history and the linked login
-- (the user account is NOT touched). Repeating it is a safe no-op.
create function public.rpc_deactivate_associate(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.associates;
begin
  if auth.uid() is null or not app.has_permission('associates', 'delete') or coalesce(app.data_scope('associates'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to deactivate associates' using errcode = '42501';
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: associate not found' using errcode = 'P0002';
  end if;
  if a.status = 'inactive' then
    return jsonb_build_object('id', p_id, 'status', 'inactive', 'changed', false);
  end if;
  update public.associates set status = 'inactive', deactivated_at = now(), deactivated_by = auth.uid() where id = p_id;
  return jsonb_build_object('id', p_id, 'status', 'inactive', 'changed', true);
end;
$$;

-- Link / unlink the login that IS this associate (Super Admin only, as for customer logins). Never creates a user, never changes a role.
-- Serialised per user so two associates racing for the same login end with exactly one link (the unique index is the final backstop).
create function public.rpc_set_associate_login(p_id uuid, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare a public.associates;
begin
  if auth.uid() is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link an associate login' using errcode = '42501';
  end if;
  if p_user_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('associate-login:' || p_user_id::text, 0));
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: associate not found' using errcode = 'P0002';
  end if;
  if a.status <> 'active' then
    raise exception 'SIGNATURE_CONFLICT: this associate is inactive; its login link cannot be changed' using errcode = '55000';
  end if;
  if a.user_id is not distinct from p_user_id then
    return jsonb_build_object('id', p_id, 'userId', p_user_id, 'changed', false);
  end if;
  if p_user_id is not null and exists (select 1 from public.associates x where x.user_id = p_user_id and x.id <> p_id) then
    raise exception 'SIGNATURE_CONFLICT: this login is already linked to another associate' using errcode = '55000';
  end if;
  update public.associates set user_id = p_user_id where id = p_id;   -- the guard re-checks panel, active user and Super Admin
  return jsonb_build_object('id', p_id, 'userId', p_user_id, 'changed', true);
end;
$$;

-- ---- RLS (default deny) and grants --------------------------------------------------------------------------------------------------------
alter table public.associate_code_counters enable row level security;   -- no policy: no end-user access at all
revoke all on public.associate_code_counters from public, anon, authenticated;

alter table public.associates enable row level security;
create policy associates_select on public.associates for select to authenticated
  using (app.has_permission('associates', 'view') and app.associate_in_scope(user_id));
-- SELECT only. No INSERT / UPDATE / DELETE policy or privilege: the four functions above are the only write paths.
revoke all on public.associates from public, anon, authenticated;
grant select on public.associates to authenticated;

alter table public.associate_rank_history enable row level security;
-- visible exactly when the associate is visible to the caller (the sub-select runs under the associates policy)
create policy associate_rank_history_select on public.associate_rank_history for select to authenticated
  using (exists (select 1 from public.associates a where a.id = associate_id));
revoke all on public.associate_rank_history from public, anon, authenticated;
grant select on public.associate_rank_history to authenticated;

revoke all on function app.associate_in_scope(uuid) from public;
grant execute on function app.associate_in_scope(uuid) to authenticated, service_role;
revoke all on function app.associates_guard() from public;
revoke all on function app.associate_rank_consistency() from public;
revoke all on function app.associate_code_counters_guard() from public;
revoke all on function app.associate_rank_history_no_change() from public;
revoke all on function app.associates_no_truncate() from public;
revoke all on function public.rpc_create_associate(text, uuid, date, text, uuid) from public;
revoke all on function public.rpc_update_associate(uuid, text, date, text) from public;
revoke all on function public.rpc_deactivate_associate(uuid) from public;
revoke all on function public.rpc_set_associate_login(uuid, uuid) from public;
grant execute on function public.rpc_create_associate(text, uuid, date, text, uuid) to authenticated;
grant execute on function public.rpc_update_associate(uuid, text, date, text) to authenticated;
grant execute on function public.rpc_deactivate_associate(uuid) to authenticated;
grant execute on function public.rpc_set_associate_login(uuid, uuid) to authenticated;
