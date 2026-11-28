-- SIGNATURE · Week 4 / Milestone 4B-1 — ASSOCIATE HIERARCHY (sponsor / upline tree, Sponsor Code, public Join, downline data scope).
-- Refs: FR-ASC-002 (upline-downline tree), FR-ASC-003/004 (SPA+ appoints juniors with a Sponsor Code), FR-ASC-005 (join form with a code → placed
--       under the sponsor), FR-ASC-006 (Team Tree), FR-ROL-003 (own data vs downline data), Table 14 P22–P24, Figure 18 (Associate self N:1 via Sponsor Code).
--
-- DEFAULTS USED WHERE THE CLIENT HAS NOT DECIDED (all PLACEHOLDER – client to confirm; each is a settings value or a documented rule):
--   * OI-8 / Q-W4-06,07: only ranks at or above `associates.sponsor_code_min_rank_level` (default 2 = SPA, FR-ASC-003/004) hold a Sponsor Code.
--   * Q-W4-08: an Admin may create a ROOT associate (no sponsor). Q-W4-09: the sponsor is the direct upline and never changes after placement.
--   * Q-W4-10/11: an inactive associate stays the upline of existing juniors but cannot sponsor NEW associates.
--   * OI-12 / Q-W4-13,14: a public joiner is stored as PENDING (no Associate Code, not in the tree, no login) until a Super Admin approves; the
--     approval gives the Associate Code, the initial rank (lowest active rank), the initial history row and the tree position.
--   * Q-W4-15/16: a duplicate is the same mobile number (among non-rejected requests); the public sponsor check answers valid / invalid only.
-- The Sponsor Code is NOT the Associate Code. Additive; the guard / scope / consistency functions of 4A are replaced (same names) to know the new columns.

-- ---- settings (placeholder) ---------------------------------------------------------------------------------------------------------------
insert into public.settings (key, value, category, description, is_placeholder) values
  ('associates.sponsor_code_min_rank_level', '2'::jsonb, 'associates',
   'PLACEHOLDER – client to confirm (OI-8): lowest rank level that holds a Sponsor Code and may sponsor new associates (2 = SPA, per FR-ASC-003).', true)
on conflict (key) do nothing;

-- ---- associates: hierarchy / contact / approval columns -------------------------------------------------------------------------------------
alter table public.associates
  add column sponsor_id       uuid references public.associates (id) on delete restrict,
  add column sponsor_code     extensions.citext unique,
  add column mobile           text check (mobile is null or mobile ~ '^[0-9]{10,15}$'),
  add column email            text check (email is null or (email = btrim(email) and length(email) between 3 and 254 and email like '_%@_%')),
  add column approval_status  text not null default 'approved' check (approval_status in ('pending', 'approved', 'rejected')),
  add column source           text not null default 'admin' check (source in ('admin', 'join')),
  add column decided_by       uuid references public.users (id) on delete restrict,
  add column decided_at       timestamptz,
  add column reject_reason    text check (reject_reason is null or length(reject_reason) between 1 and 500);

-- A public joiner has no staff actor and gets its Associate Code only when approved.
alter table public.associates alter column created_by drop not null;
alter table public.associates alter column associate_code drop not null;
alter table public.associates alter column code_series drop not null;
alter table public.associates alter column code_seq drop not null;
alter table public.associates add constraint associates_no_self_sponsor check (sponsor_id is null or sponsor_id <> id);
alter table public.associates add constraint associates_creator_check check (created_by is not null or source = 'join');
alter table public.associates add constraint associates_code_when_approved check ((approval_status = 'approved') = (associate_code is not null));
alter table public.associates add constraint associates_join_has_sponsor check (source <> 'join' or sponsor_id is not null);
-- the decision columns are only meaningful for pending -> decided; for admin-created rows they record the creation
alter table public.associates add constraint associates_decision_check check (
  (approval_status = 'pending' and decided_at is null and reject_reason is null)
  or (approval_status = 'approved' and reject_reason is null)
  or (approval_status = 'rejected' and decided_at is not null and reject_reason is not null));

create index associates_sponsor_idx on public.associates (sponsor_id);
create index associates_approval_idx on public.associates (approval_status, created_at);
create unique index associates_mobile_idx on public.associates (mobile) where mobile is not null and approval_status <> 'rejected';

-- ---- closure table (ancestor, descendant, depth): maintained ONLY by trigger; no end-user access ---------------------------------------
create table public.associate_closure (
  ancestor_id    uuid not null references public.associates (id) on delete restrict,
  descendant_id  uuid not null references public.associates (id) on delete restrict,
  depth          integer not null check (depth >= 0),
  primary key (ancestor_id, descendant_id),
  check ((depth = 0) = (ancestor_id = descendant_id))
);
create index associate_closure_desc_idx on public.associate_closure (descendant_id);
insert into public.associate_closure (ancestor_id, descendant_id, depth) select id, id, 0 from public.associates;
alter table public.associate_closure enable row level security;
revoke all on public.associate_closure from public, anon, authenticated;

create function app.associate_closure_add() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.approval_status <> 'approved'
     or exists (select 1 from public.associate_closure c where c.descendant_id = new.id and c.depth = 0) then
    return null;
  end if;
  insert into public.associate_closure (ancestor_id, descendant_id, depth) values (new.id, new.id, 0);
  if new.sponsor_id is not null then
    -- the sponsor is already in the tree (guard) and can never be changed, so no cycle is possible
    insert into public.associate_closure (ancestor_id, descendant_id, depth)
    select c.ancestor_id, new.id, c.depth + 1 from public.associate_closure c where c.descendant_id = new.sponsor_id;
  end if;
  return null;
end;
$$;
create trigger associates_closure after insert or update of approval_status on public.associates
  for each row execute function app.associate_closure_add();
create function app.associate_closure_no_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: the team tree cannot be edited directly' using errcode = '42501';
end;
$$;
-- (rows are only ever inserted by the trigger above)
create trigger associate_closure_no_update before update or delete on public.associate_closure
  for each row execute function app.associate_closure_no_change();
create trigger associate_closure_no_truncate before truncate on public.associate_closure
  for each statement execute function app.associate_closure_no_change();

-- ---- helpers --------------------------------------------------------------------------------------------------------------------------------
create function app.sponsor_min_level() returns integer
language sql stable security definer set search_path = ''
as $$ select coalesce((select (s.value #>> '{}')::integer from public.settings s where s.key = 'associates.sponsor_code_min_rank_level'), 2) $$;

create function app.current_associate_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select a.id from public.associates a where a.user_id = auth.uid() and a.approval_status = 'approved' limit 1 $$;

-- true for the caller's own associate and everyone below it (closure includes the depth-0 self row)
create function app.associate_in_downline(p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_id is not null and exists (
    select 1 from public.associate_closure c where c.ancestor_id = app.current_associate_id() and c.descendant_id = p_id)
$$;

-- Row visibility for the associates module (replaces the 4A rule; the old function stays for compatibility).
create function app.associate_visible(p_id uuid, p_user_id uuid, p_approval text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('associates')
    when 'all' then true
    when 'own' then p_user_id is not null and p_user_id = auth.uid()
    when 'self_downline' then p_approval = 'approved' and app.associate_in_downline(p_id)
    else false
  end
$$;

-- Issues the Sponsor Code to an ACTIVE approved associate whose rank qualifies (idempotent). Called by create / approve now and by promotion later.
create function app.issue_sponsor_code(p_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  a      public.associates;
  v_lvl  integer;
  v_code text;
  i      integer := 0;
begin
  select * into a from public.associates x where x.id = p_id for update;
  if not found or a.sponsor_code is not null or a.approval_status <> 'approved' or a.status <> 'active' then
    return a.sponsor_code::text;
  end if;
  select r.level into v_lvl from public.ranks r where r.id = a.rank_id;
  if v_lvl < app.sponsor_min_level() then
    return null;
  end if;
  loop
    v_code := 'SP-' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8));
    begin
      update public.associates set sponsor_code = v_code where id = p_id;
      return v_code;
    exception when unique_violation then
      i := i + 1;
      if i > 10 then raise; end if;
    end;
  end loop;
end;
$$;

-- ---- guard (replaces 4A; same name / trigger) -----------------------------------------------------------------------------------------------
create or replace function app.associates_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ok    boolean;
  v_panel text;
  v_sp    public.associates;
  v_lvl   integer;
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: associates are never deleted (use Deactivate)' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'active' or new.deactivated_at is not null then
      raise exception 'SIGNATURE_INVALID: a new associate is always active' using errcode = '22023';
    end if;
    if (new.source = 'admin' and new.approval_status <> 'approved') or (new.source = 'join' and new.approval_status <> 'pending') then
      raise exception 'SIGNATURE_INVALID: invalid approval state for a new associate' using errcode = '22023';
    end if;
    if new.sponsor_code is not null then
      raise exception 'SIGNATURE_INVALID: the Sponsor Code is issued by the system' using errcode = '22023';
    end if;
    select r.is_active into v_ok from public.ranks r where r.id = new.rank_id;
    if not coalesce(v_ok, false) then
      raise exception 'SIGNATURE_INVALID: choose an active rank' using errcode = '22023';
    end if;
    if new.sponsor_id is not null then
      select * into v_sp from public.associates s where s.id = new.sponsor_id;
      select r.level into v_lvl from public.ranks r where r.id = v_sp.rank_id;
      if not found or v_sp.approval_status <> 'approved' or v_sp.status <> 'active' or v_lvl < app.sponsor_min_level() then
        raise exception 'SIGNATURE_INVALID: this sponsor cannot sponsor new associates' using errcode = '22023';
      end if;
    end if;
  else
    if new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
       or new.idempotency_key is distinct from old.idempotency_key or new.sponsor_id is distinct from old.sponsor_id
       or new.source is distinct from old.source then
      raise exception 'SIGNATURE_INVALID: the creation details and the sponsor cannot be changed' using errcode = '42501';
    end if;
    -- code / numbering: immutable once set (a pending joiner receives its code exactly once, at approval)
    if (old.associate_code is not null and (new.associate_code is distinct from old.associate_code
          or new.code_series is distinct from old.code_series or new.code_seq is distinct from old.code_seq))
       or (old.associate_code is null and new.associate_code is not null and not (old.approval_status = 'pending' and new.approval_status = 'approved')) then
      raise exception 'SIGNATURE_INVALID: the Associate Code and creation details cannot be changed' using errcode = '42501';
    end if;
    if old.sponsor_code is not null and new.sponsor_code is distinct from old.sponsor_code then
      raise exception 'SIGNATURE_INVALID: the Sponsor Code cannot be changed' using errcode = '42501';
    end if;
    if new.approval_status is distinct from old.approval_status
       and not (old.approval_status = 'pending' and new.approval_status in ('approved', 'rejected')) then
      raise exception 'SIGNATURE_INVALID: this approval decision cannot be changed' using errcode = '42501';
    end if;
    if new.approval_status = old.approval_status and (new.decided_by is distinct from old.decided_by
       or new.decided_at is distinct from old.decided_at or new.reject_reason is distinct from old.reject_reason) then
      raise exception 'SIGNATURE_INVALID: this approval decision cannot be changed' using errcode = '42501';
    end if;
    -- rank changes only through a future promotion path (4G)
    if new.rank_id is distinct from old.rank_id then
      raise exception 'SIGNATURE_INVALID: the rank cannot be changed here (rank changes are not available yet)' using errcode = '42501';
    end if;
    -- lifecycle: active -> inactive only (no reactivation); an inactive associate is frozen
    if old.status = 'inactive' then
      raise exception 'SIGNATURE_CONFLICT: this associate is inactive and cannot be changed' using errcode = '55000';
    end if;
    if new.status = 'inactive' and (new.full_name is distinct from old.full_name or new.joining_date is distinct from old.joining_date
       or new.gst is distinct from old.gst or new.user_id is distinct from old.user_id or new.mobile is distinct from old.mobile
       or new.email is distinct from old.email) then
      raise exception 'SIGNATURE_INVALID: deactivation cannot change other fields' using errcode = '22023';
    end if;
  end if;

  if (tg_op = 'INSERT' and new.user_id is not null) or (tg_op = 'UPDATE' and new.user_id is distinct from old.user_id) then
    if new.user_id is not null then
      if new.approval_status <> 'approved' then
        raise exception 'SIGNATURE_INVALID: only an approved associate can be linked to a login' using errcode = '22023';
      end if;
      select r.panel, (u.status = 'active' and r.is_active) into v_panel, v_ok
      from public.users u join public.roles r on r.id = u.role_id where u.id = new.user_id;
      if v_panel is distinct from 'advisor' then
        raise exception 'SIGNATURE_INVALID: only a user in the advisor panel can be linked to an associate' using errcode = '22023';
      end if;
      if not coalesce(v_ok, false) then
        raise exception 'SIGNATURE_INVALID: only an active user can be linked to an associate' using errcode = '22023';
      end if;
    end if;
    if auth.uid() is not null and not app.is_super_admin() then
      raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link an associate login' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Rank-history consistency applies to APPROVED associates only (a pending / rejected joiner has no history yet).
create or replace function app.associate_rank_consistency() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_id    uuid := coalesce((to_jsonb(new) ->> 'associate_id')::uuid, (to_jsonb(new) ->> 'id')::uuid);
  v_rank  uuid;
  v_appr  text;
  v_first text;
  v_last  uuid;
begin
  select a.rank_id, a.approval_status into v_rank, v_appr from public.associates a where a.id = v_id;
  if v_appr is distinct from 'approved' then
    return null;
  end if;
  select h.reason into v_first from public.associate_rank_history h where h.associate_id = v_id and h.seq = 1;
  select h.to_rank_id into v_last from public.associate_rank_history h where h.associate_id = v_id order by h.seq desc limit 1;
  if v_first is distinct from 'initial' or v_last is distinct from v_rank then
    raise exception 'SIGNATURE_INVALID: an associate''s current rank must match its rank history' using errcode = '23514';
  end if;
  return null;
end;
$$;

-- ---- policy ---------------------------------------------------------------------------------------------------------------------------------
drop policy associates_select on public.associates;
create policy associates_select on public.associates for select to authenticated
  using (app.has_permission('associates', 'view') and app.associate_visible(id, user_id, approval_status));

-- ---- write paths ----------------------------------------------------------------------------------------------------------------------------
-- Add Associate (admin): optional sponsor (the direct upline), optional contact. Replaces the 5-argument 4A function (those calls still work).
drop function public.rpc_create_associate(text, uuid, date, text, uuid);
create function public.rpc_create_associate(
  p_full_name text, p_rank_id uuid, p_joining_date date, p_gst text, p_idempotency_key uuid,
  p_sponsor_id uuid default null, p_mobile text default null, p_email text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  a        public.associates;
  c        public.associate_code_counters;
  v_gst    text := nullif(btrim(coalesce(p_gst, '')), '');
  v_mobile text := nullif(btrim(coalesce(p_mobile, '')), '');
  v_email  text := nullif(btrim(coalesce(p_email, '')), '');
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
  if v_mobile is not null and v_mobile !~ '^[0-9]{10,15}$' then
    raise exception 'SIGNATURE_INVALID: enter a valid mobile number (digits only)' using errcode = '22023';
  end if;
  if p_rank_id is null or not exists (select 1 from public.ranks r where r.id = p_rank_id and r.is_active) then
    raise exception 'SIGNATURE_INVALID: choose an active rank' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('associate:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into a from public.associates x where x.created_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if a.full_name = btrim(p_full_name) and a.rank_id = p_rank_id and a.joining_date = p_joining_date and a.gst is not distinct from v_gst
       and a.sponsor_id is not distinct from p_sponsor_id and a.mobile is not distinct from v_mobile and a.email is not distinct from v_email then
      return jsonb_build_object('id', a.id, 'associateCode', a.associate_code::text, 'sponsorCode', a.sponsor_code::text, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different associate' using errcode = '55000';
  end if;
  if v_mobile is not null and exists (select 1 from public.associates x where x.mobile = v_mobile and x.approval_status <> 'rejected') then
    raise exception 'SIGNATURE_CONFLICT: an associate with this mobile number already exists' using errcode = '55000';
  end if;
  if p_sponsor_id is not null then
    perform 1 from public.associates s where s.id = p_sponsor_id for share;   -- guard re-checks active / approved / rank
  end if;

  update public.associate_code_counters set last_seq = last_seq + 1 where series = 'default' returning * into c;
  if not found then
    raise exception 'SIGNATURE_INVALID: the associate code counter is missing' using errcode = '22023';
  end if;

  insert into public.associates (associate_code, code_series, code_seq, full_name, rank_id, joining_date, gst, idempotency_key, created_by,
                                 sponsor_id, mobile, email, approval_status, source, decided_by, decided_at)
  values (c.prefix || lpad(c.last_seq::text, c.pad_width, '0'), c.series, c.last_seq, btrim(p_full_name), p_rank_id, p_joining_date,
          v_gst, p_idempotency_key, v_actor, p_sponsor_id, v_mobile, v_email, 'approved', 'admin', v_actor, now())
  returning * into a;
  insert into public.associate_rank_history (associate_id, seq, from_rank_id, to_rank_id, reason, actor_id)
  values (a.id, 1, null, a.rank_id, 'initial', v_actor);
  perform app.issue_sponsor_code(a.id);
  return jsonb_build_object('id', a.id, 'associateCode', a.associate_code::text,
                            'sponsorCode', (select x.sponsor_code::text from public.associates x where x.id = a.id), 'replayed', false);
end;
$$;

-- Edit: name, joining date, GST (+ contact). Approved and active only.
drop function public.rpc_update_associate(uuid, text, date, text);
create function public.rpc_update_associate(
  p_id uuid, p_full_name text, p_joining_date date, p_gst text, p_mobile text default null, p_email text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a        public.associates;
  v_gst    text := nullif(btrim(coalesce(p_gst, '')), '');
  v_mobile text := nullif(btrim(coalesce(p_mobile, '')), '');
  v_email  text := nullif(btrim(coalesce(p_email, '')), '');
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
  if v_mobile is not null and v_mobile !~ '^[0-9]{10,15}$' then
    raise exception 'SIGNATURE_INVALID: enter a valid mobile number (digits only)' using errcode = '22023';
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: associate not found' using errcode = 'P0002';
  end if;
  if a.status <> 'active' or a.approval_status <> 'approved' then
    raise exception 'SIGNATURE_CONFLICT: this associate is inactive or not approved and cannot be edited' using errcode = '55000';
  end if;
  if v_mobile is not null and exists (select 1 from public.associates x where x.mobile = v_mobile and x.id <> p_id and x.approval_status <> 'rejected') then
    raise exception 'SIGNATURE_CONFLICT: an associate with this mobile number already exists' using errcode = '55000';
  end if;
  update public.associates set full_name = btrim(p_full_name), joining_date = p_joining_date, gst = v_gst, mobile = v_mobile, email = v_email
  where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;

-- Public Join (FR-ASC-005): called ONLY by the server (service role) after rate limiting. Every failure about the code is the same generic error.
create function public.rpc_join_associate(p_sponsor_code text, p_full_name text, p_mobile text, p_email text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s        public.associates;
  v_lvl    integer;
  v_rank   uuid;
  v_name   text := btrim(coalesce(p_full_name, ''));
  v_mobile text := btrim(coalesce(p_mobile, ''));
  v_email  text := nullif(btrim(coalesce(p_email, '')), '');
  a        public.associates;
begin
  if v_name = '' or length(v_name) > 120 then
    raise exception 'SIGNATURE_INVALID: enter your name (at most 120 characters)' using errcode = '22023';
  end if;
  if v_mobile !~ '^[0-9]{10,15}$' then
    raise exception 'SIGNATURE_INVALID: enter a valid mobile number (digits only)' using errcode = '22023';
  end if;
  select x.* into s from public.associates x where x.sponsor_code = upper(btrim(coalesce(p_sponsor_code, '')));
  select r.level into v_lvl from public.ranks r where r.id = s.rank_id;
  if not found or s.approval_status <> 'approved' or s.status <> 'active' or v_lvl < app.sponsor_min_level() then
    raise exception 'SIGNATURE_INVALID: this Sponsor Code is not valid' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('associate-mobile:' || v_mobile, 0));
  if exists (select 1 from public.associates x where x.mobile = v_mobile and x.approval_status <> 'rejected') then
    raise exception 'SIGNATURE_CONFLICT: a request or associate with this mobile number already exists' using errcode = '55000';
  end if;
  select r.id into v_rank from public.ranks r where r.is_active order by r.level limit 1;
  insert into public.associates (full_name, rank_id, joining_date, idempotency_key, sponsor_id, mobile, email, approval_status, source)
  values (v_name, v_rank, (now() at time zone 'Asia/Kolkata')::date, gen_random_uuid(), s.id, v_mobile, v_email, 'pending', 'join')
  returning * into a;
  return jsonb_build_object('id', a.id, 'status', 'pending');
end;
$$;

-- Public sponsor check: valid / invalid only (Q-W4-16 default); never returns a name.
create function public.rpc_check_sponsor_code(p_code text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.associates s join public.ranks r on r.id = s.rank_id
    where s.sponsor_code = upper(btrim(coalesce(p_code, ''))) and s.approval_status = 'approved' and s.status = 'active'
      and r.level >= app.sponsor_min_level())
$$;

-- Approve / reject a join request (associates.edit + scope all). Approve = code + rank history + sponsor code (if the rank qualifies) + tree position.
create function public.rpc_decide_join(p_id uuid, p_approve boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a        public.associates;
  c        public.associate_code_counters;
  v_actor  uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_sp     public.associates;
  v_lvl    integer;
begin
  if v_actor is null or not app.has_permission('associates', 'edit') or coalesce(app.data_scope('associates'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to decide join requests' using errcode = '42501';
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: join request not found' using errcode = 'P0002';
  end if;
  if a.approval_status <> 'pending' then
    raise exception 'SIGNATURE_CONFLICT: this request was already decided' using errcode = '55000';
  end if;
  if p_approve then
    select * into v_sp from public.associates s where s.id = a.sponsor_id;
    select r.level into v_lvl from public.ranks r where r.id = v_sp.rank_id;
    if v_sp.approval_status <> 'approved' or v_sp.status <> 'active' or v_lvl < app.sponsor_min_level() then
      raise exception 'SIGNATURE_CONFLICT: the sponsor can no longer sponsor new associates' using errcode = '55000';
    end if;
    update public.associate_code_counters set last_seq = last_seq + 1 where series = 'default' returning * into c;
    update public.associates set approval_status = 'approved', decided_by = v_actor, decided_at = now(),
           associate_code = c.prefix || lpad(c.last_seq::text, c.pad_width, '0'), code_series = c.series, code_seq = c.last_seq
    where id = p_id;
    insert into public.associate_rank_history (associate_id, seq, from_rank_id, to_rank_id, reason, actor_id)
    values (p_id, 1, null, a.rank_id, 'initial', v_actor);
    perform app.issue_sponsor_code(p_id);
    return jsonb_build_object('id', p_id, 'status', 'approved');
  end if;
  if v_reason is null then
    raise exception 'SIGNATURE_INVALID: enter the reason for rejecting this request' using errcode = '22023';
  end if;
  update public.associates set approval_status = 'rejected', decided_by = v_actor, decided_at = now(), reject_reason = left(v_reason, 500)
  where id = p_id;
  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

-- ---- grants ---------------------------------------------------------------------------------------------------------------------------------
revoke all on function app.associate_closure_add() from public;
revoke all on function app.associate_closure_no_change() from public;
revoke all on function app.sponsor_min_level() from public;
revoke all on function app.issue_sponsor_code(uuid) from public;
revoke all on function app.current_associate_id() from public;
revoke all on function app.associate_in_downline(uuid) from public;
revoke all on function app.associate_visible(uuid, uuid, text) from public;
grant execute on function app.current_associate_id() to authenticated, service_role;
grant execute on function app.associate_in_downline(uuid) to authenticated, service_role;
grant execute on function app.associate_visible(uuid, uuid, text) to authenticated, service_role;
grant execute on function app.sponsor_min_level() to authenticated, service_role;
revoke all on function public.rpc_create_associate(text, uuid, date, text, uuid, uuid, text, text) from public;
revoke all on function public.rpc_update_associate(uuid, text, date, text, text, text) from public;
revoke all on function public.rpc_join_associate(text, text, text, text) from public, anon, authenticated;
revoke all on function public.rpc_check_sponsor_code(text) from public, anon, authenticated;
revoke all on function public.rpc_decide_join(uuid, boolean, text) from public;
grant execute on function public.rpc_create_associate(text, uuid, date, text, uuid, uuid, text, text) to authenticated;
grant execute on function public.rpc_update_associate(uuid, text, date, text, text, text) to authenticated;
grant execute on function public.rpc_decide_join(uuid, boolean, text) to authenticated;
grant execute on function public.rpc_join_associate(text, text, text, text) to service_role;
grant execute on function public.rpc_check_sponsor_code(text) to service_role;
