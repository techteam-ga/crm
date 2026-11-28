-- SIGNATURE · Associate self-registration / onboarding through a Sponsor link (FR-ASC-005, FR-AUT-008 / OI-12, Q-W4-13).
--
-- OWNER DECISIONS (2026-11-21):
--   * The applicant chooses a User ID and password on the Join Form. The login exists at once but holds the role "Associate Applicant" (advisor panel,
--     NO module permissions): signing in shows only the Application page (status, then the Complete-Profile form).
--   * A pending request may be approved / rejected by staff holding associates.edit with scope all (as before) OR by the sponsor OR by any upline of
--     the sponsor (an active, approved, fully onboarded associate).
--   * After approval the applicant completes KYC (address, PAN, Aadhaar, profession, documents), bank details, a nominee and the joining fee. Submitting
--     that form ACTIVATES the associate at once: the login switches to the "Property Advisor" role and is linked to the associate.
-- Approval semantics of 4B are unchanged (Associate Code, initial rank history, Sponsor Code if the rank qualifies, tree position), so commission,
-- payouts, career and sales attribution are untouched. Old pending requests (created without a login) still approve exactly as before.
--
-- PLACEHOLDERS (client to confirm; registered in docs/PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md):
--   * associates.joining_fee_amount = 0 (0 = no joining fee is collected) and associates.joining_fee_modes.
--   * Associate document types (PAN card, Address proof, Photograph, Bank proof), all required.
-- PAN, Aadhaar and Profession are stored on public.associates (columns added by 20270503100000_identity_fields; same checks), not duplicated here.
-- Additive. The only replaced objects are app.associate_visible's policy user (new v2 function) and public.rpc_decide_join (same signature).

-- ---- role, settings, masters, audit actions -------------------------------------------------------------------------------------------------
insert into public.roles (name, description, panel, is_system) values
  ('Associate Applicant', 'Self-registered associate awaiting approval / profile completion. No module access (Application page only).', 'advisor', false)
on conflict (name) do nothing;

insert into public.settings (key, value, category, description, is_placeholder) values
  ('associates.joining_fee_amount', '0'::jsonb, 'associates',
   'PLACEHOLDER – client to confirm: joining fee a self-registered associate records before activation (0 = not collected).', true),
  ('associates.joining_fee_modes', '["UPI", "Bank transfer", "Cheque", "Cash"]'::jsonb, 'associates',
   'PLACEHOLDER – client to confirm: payment modes offered for the joining fee.', true)
on conflict (key) do nothing;

insert into public.master_types (key, label) values ('associate_document_type', 'Associate Document Types') on conflict (key) do nothing;
insert into public.master_items (master_type, label, code, sort_order, meta)
select 'associate_document_type', v.label, v.code, v.ord, jsonb_build_object('required', true, 'placeholder', true)
from (values ('PAN card', 'pan', 1), ('Address proof', 'address', 2), ('Photograph', 'photo', 3), ('Bank proof (cancelled cheque / passbook)', 'bank', 4))
  as v(label, code, ord)
where not exists (select 1 from public.master_items m where m.master_type = 'associate_document_type' and lower(m.label) = lower(v.label));

insert into app.audit_actions (action, description) values
  ('associates.join_submitted', 'A public applicant submitted the Join Form (pending login created)'),
  ('associates.document_uploaded', 'An applicant uploaded an onboarding document'),
  ('associates.onboarding_completed', 'An approved applicant completed the profile and was activated')
on conflict (action) do nothing;

-- ---- associates: onboarding columns ----------------------------------------------------------------------------------------------------------
alter table public.associates
  add column applicant_user_id    uuid unique references public.users (id) on delete restrict,
  add column onboarding_status    text not null default 'active'
    check (onboarding_status in ('awaiting_approval', 'profile_pending', 'active', 'rejected')),
  add column profile_completed_at timestamptz;
alter table public.associates add constraint associates_applicant_join check (applicant_user_id is null or source = 'join');
alter table public.associates add constraint associates_onboarding_consistency check (
  (onboarding_status = 'awaiting_approval' and approval_status = 'pending')
  or (onboarding_status = 'rejected' and approval_status = 'rejected')
  or (onboarding_status = 'profile_pending' and approval_status = 'approved' and applicant_user_id is not null and user_id is null)
  or (onboarding_status = 'active' and approval_status = 'approved')) not valid;

-- backfill (pending / rejected rows only; every other row keeps the default 'active')
update public.associates set onboarding_status = 'awaiting_approval' where approval_status = 'pending' and status = 'active';
update public.associates set onboarding_status = 'rejected' where approval_status = 'rejected' and status = 'active';
alter table public.associates validate constraint associates_onboarding_consistency;

-- a new row's onboarding state follows its approval state (the old 4-argument join and admin creation need no change)
create function app.associates_onboarding_default() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.onboarding_status := case when new.approval_status = 'pending' then 'awaiting_approval' else 'active' end;
  new.profile_completed_at := null;
  return new;
end;
$$;
create trigger associates_b_onboarding_default before insert on public.associates
  for each row execute function app.associates_onboarding_default();

-- forward-only onboarding transitions; the applicant login never changes
create function app.associates_onboarding_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.applicant_user_id is distinct from old.applicant_user_id then
    raise exception 'SIGNATURE_INVALID: the applicant login cannot be changed' using errcode = '42501';
  end if;
  if new.onboarding_status is distinct from old.onboarding_status and not (
       (old.onboarding_status = 'awaiting_approval' and new.onboarding_status in ('profile_pending', 'active', 'rejected'))
    or (old.onboarding_status = 'profile_pending' and new.onboarding_status = 'active')) then
    raise exception 'SIGNATURE_INVALID: this onboarding step cannot be changed' using errcode = '42501';
  end if;
  if new.profile_completed_at is distinct from old.profile_completed_at
     and not (old.onboarding_status = 'profile_pending' and new.onboarding_status = 'active') then
    raise exception 'SIGNATURE_INVALID: the profile completion time cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger associates_c_onboarding_guard before update on public.associates
  for each row execute function app.associates_onboarding_guard();

-- ---- onboarding detail tables ----------------------------------------------------------------------------------------------------------------
create table public.associate_profiles (
  associate_id         uuid primary key references public.associates (id) on delete restrict,
  date_of_birth        date check (date_of_birth is null or date_of_birth between date '1900-01-01' and current_date),
  address_line         text check (address_line is null or length(btrim(address_line)) between 1 and 300),
  city                 text check (city is null or length(btrim(city)) between 1 and 80),
  state                text check (state is null or length(btrim(state)) between 1 and 80),
  pincode              text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  bank_account_holder  text check (bank_account_holder is null or length(btrim(bank_account_holder)) between 1 and 120),
  bank_account_number  text check (bank_account_number is null or bank_account_number ~ '^[0-9]{6,20}$'),
  bank_ifsc            text check (bank_ifsc is null or bank_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_name            text check (bank_name is null or length(btrim(bank_name)) between 1 and 120),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.associate_nominees (
  associate_id  uuid primary key references public.associates (id) on delete restrict,
  name          text not null check (length(btrim(name)) between 1 and 120),
  relationship  text check (relationship is null or length(btrim(relationship)) between 1 and 60),
  phone         text check (phone is null or phone ~ '^[0-9]{10,15}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.associate_documents (
  id                 uuid primary key default gen_random_uuid(),
  associate_id       uuid not null references public.associates (id) on delete restrict,
  document_type_id   uuid not null references public.master_items (id) on delete restrict,
  storage_path       text not null unique,
  original_filename  text not null check (length(original_filename) between 1 and 200),
  content_type       text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes         integer not null check (size_bytes > 0),
  sha256             text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_by         uuid not null references public.users (id) on delete restrict,
  created_at         timestamptz not null default now(),
  check (storage_path ~ ('^associates/' || associate_id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png)$'))
);
create index associate_documents_assoc_idx on public.associate_documents (associate_id, created_at desc);

create table public.associate_joining_fees (
  associate_id  uuid primary key references public.associates (id) on delete restrict,
  amount        numeric(14,2) not null check (amount > 0),
  mode          text not null check (length(btrim(mode)) between 1 and 40),
  reference     text not null check (length(btrim(reference)) between 1 and 80),
  paid_on       date not null check (paid_on <= current_date),
  status        text not null default 'recorded' check (status in ('recorded', 'verified')),
  verified_by   uuid references public.users (id) on delete restrict,
  verified_at   timestamptz,
  created_at    timestamptz not null default now(),
  check ((status = 'verified') = (verified_at is not null))
);

create trigger associate_profiles_touch before update on public.associate_profiles for each row execute function app.touch_updated_at();
create trigger associate_nominees_touch before update on public.associate_nominees for each row execute function app.touch_updated_at();
create trigger associate_profiles_audit after insert or update on public.associate_profiles for each row execute function app.audit_row_change('associate_id');
create trigger associate_nominees_audit after insert or update on public.associate_nominees for each row execute function app.audit_row_change('associate_id');
create trigger associate_documents_audit after insert on public.associate_documents for each row execute function app.audit_row_change('id');
create trigger associate_joining_fees_audit after insert or update on public.associate_joining_fees for each row execute function app.audit_row_change('associate_id');

create function app.associate_documents_no_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: onboarding documents are append-only' using errcode = '42501';
end;
$$;
create trigger associate_documents_no_change before update or delete on public.associate_documents
  for each row execute function app.associate_documents_no_change();

-- Visibility of the onboarding details: the person themself (applicant or linked login) and staff with associates scope all.
create function app.associate_onboarding_visible(p_associate_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.associates a where a.id = p_associate_id
      and (a.applicant_user_id = auth.uid() or a.user_id = auth.uid()
           or (app.has_permission('associates', 'view') and app.data_scope('associates') = 'all')))
$$;

alter table public.associate_profiles enable row level security;
alter table public.associate_nominees enable row level security;
alter table public.associate_documents enable row level security;
alter table public.associate_joining_fees enable row level security;
revoke all on public.associate_profiles, public.associate_nominees, public.associate_documents, public.associate_joining_fees from public, anon, authenticated;
grant select on public.associate_profiles, public.associate_nominees, public.associate_documents, public.associate_joining_fees to authenticated;
create policy associate_profiles_select on public.associate_profiles for select to authenticated using (app.associate_onboarding_visible(associate_id));
create policy associate_nominees_select on public.associate_nominees for select to authenticated using (app.associate_onboarding_visible(associate_id));
create policy associate_documents_select on public.associate_documents for select to authenticated using (app.associate_onboarding_visible(associate_id));
create policy associate_joining_fees_select on public.associate_joining_fees for select to authenticated using (app.associate_onboarding_visible(associate_id));

-- ---- visibility: uplines see the PENDING requests placed under their downline ----------------------------------------------------------------
create function app.associate_visible_v2(p_id uuid, p_user_id uuid, p_approval text, p_sponsor_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('associates')
    when 'all' then true
    when 'own' then p_user_id is not null and p_user_id = auth.uid()
    when 'self_downline' then (p_approval = 'approved' and app.associate_in_downline(p_id))
                           or (p_approval = 'pending' and app.associate_in_downline(p_sponsor_id))
    else false
  end
$$;
drop policy associates_select on public.associates;
create policy associates_select on public.associates for select to authenticated
  using (app.has_permission('associates', 'view') and app.associate_visible_v2(id, user_id, approval_status, sponsor_id));

-- ---- helpers --------------------------------------------------------------------------------------------------------------------------------
-- The caller may decide this request: staff (associates.edit + scope all) or the sponsor / any upline of the sponsor who is fully onboarded.
create function app.can_decide_join(p_sponsor_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and (
    (app.has_permission('associates', 'edit') and coalesce(app.data_scope('associates'), '') = 'all')
    or exists (
      select 1 from public.associates me
      join public.associate_closure c on c.ancestor_id = me.id and c.descendant_id = p_sponsor_id
      where me.user_id = auth.uid() and me.approval_status = 'approved' and me.status = 'active' and me.onboarding_status = 'active'))
$$;

-- logins of the sponsor and every upline of the sponsor (for notifications)
create function app.join_request_recipients(p_sponsor_id uuid) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct a.user_id from public.associate_closure c join public.associates a on a.id = c.ancestor_id
  where c.descendant_id = p_sponsor_id and a.user_id is not null and a.status = 'active'
$$;

create function app.setting_num(p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = ''
as $$ select coalesce((select (s.value #>> '{}')::numeric from public.settings s where s.key = p_key), p_default) $$;

-- ---- Join v2: login + pending request in one transaction (service role only; the server created the Auth account first) ---------------------
create function public.rpc_join_associate_v2(
  p_sponsor_code text, p_full_name text, p_mobile text, p_email text, p_date_of_birth date, p_city text, p_state text,
  p_login_id text, p_auth_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s        public.associates;
  v_lvl    integer;
  v_rank   uuid;
  v_role   uuid;
  v_name   text := btrim(coalesce(p_full_name, ''));
  v_mobile text := btrim(coalesce(p_mobile, ''));
  v_email  text := nullif(btrim(coalesce(p_email, '')), '');
  v_login  text := lower(btrim(coalesce(p_login_id, '')));
  v_city   text := nullif(btrim(coalesce(p_city, '')), '');
  v_state  text := nullif(btrim(coalesce(p_state, '')), '');
  v_rcpt   uuid;
  a        public.associates;
begin
  if p_auth_id is null then
    raise exception 'SIGNATURE_INVALID: the login account is missing' using errcode = '22023';
  end if;
  if v_name = '' or length(v_name) > 120 then
    raise exception 'SIGNATURE_INVALID: enter your name (at most 120 characters)' using errcode = '22023';
  end if;
  if v_mobile !~ '^[0-9]{10,15}$' then
    raise exception 'SIGNATURE_INVALID: enter a valid mobile number (digits only)' using errcode = '22023';
  end if;
  if v_login !~ '^[a-z0-9._-]{4,32}$' then
    raise exception 'SIGNATURE_INVALID: the User ID must be 4-32 characters: letters, digits, dot, dash or underscore' using errcode = '22023';
  end if;
  if p_date_of_birth is not null and (p_date_of_birth < date '1900-01-01' or p_date_of_birth > current_date) then
    raise exception 'SIGNATURE_INVALID: enter a valid date of birth' using errcode = '22023';
  end if;
  select x.* into s from public.associates x where x.sponsor_code = upper(btrim(coalesce(p_sponsor_code, '')));
  select r.level into v_lvl from public.ranks r where r.id = s.rank_id;
  if not found or s.approval_status <> 'approved' or s.status <> 'active' or v_lvl < app.sponsor_min_level() then
    raise exception 'SIGNATURE_INVALID: this Sponsor Code is not valid' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('associate-mobile:' || v_mobile, 0));
  perform pg_advisory_xact_lock(hashtextextended('user-login:' || v_login, 0));
  if exists (select 1 from public.associates x where x.mobile = v_mobile and x.approval_status <> 'rejected') then
    raise exception 'SIGNATURE_CONFLICT: a request or associate with this mobile number already exists' using errcode = '55000';
  end if;
  if exists (select 1 from public.users u where u.user_id = v_login) then
    raise exception 'SIGNATURE_CONFLICT: this User ID is already taken, choose another' using errcode = '55000';
  end if;
  select r.id into v_role from public.roles r where r.name = 'Associate Applicant' and not r.is_system and r.is_active;
  if v_role is null then
    raise exception 'SIGNATURE_INVALID: registration is not available right now' using errcode = '22023';
  end if;
  select r.id into v_rank from public.ranks r where r.is_active order by r.level limit 1;

  insert into public.users (id, user_id, full_name, role_id, status, must_change_password, password_changed_at)
  values (p_auth_id, v_login, v_name, v_role, 'active', false, now());
  insert into public.associates (full_name, rank_id, joining_date, idempotency_key, sponsor_id, mobile, email, approval_status, source, applicant_user_id)
  values (v_name, v_rank, (now() at time zone 'Asia/Kolkata')::date, gen_random_uuid(), s.id, v_mobile, v_email, 'pending', 'join', p_auth_id)
  returning * into a;
  insert into public.associate_profiles (associate_id, date_of_birth, city, state) values (a.id, p_date_of_birth, v_city, v_state);

  perform app.write_audit('associates.join_submitted', p_auth_id, v_login, 'success', 'associates', a.id::text,
                          jsonb_build_object('sponsor_id', s.id), null, null);
  for v_rcpt in select app.join_request_recipients(s.id) loop
    perform app.notify(v_rcpt, 'join_request', 'New team join request', v_name || ' registered with your team''s Sponsor Code and is waiting for approval.',
                       'associate', a.id, '/associates/' || a.id::text, 'join_request:' || a.id::text);
  end loop;
  return jsonb_build_object('id', a.id, 'status', 'pending', 'loginId', v_login);
end;
$$;

-- ---- Decide (replaces 4B; same signature): staff OR the sponsor / an upline of the sponsor ---------------------------------------------------
create or replace function public.rpc_decide_join(p_id uuid, p_approve boolean, p_reason text default null) returns jsonb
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
  if v_actor is null or not app.has_permission('associates', 'view') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to decide join requests' using errcode = '42501';
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: join request not found' using errcode = 'P0002';
  end if;
  if not app.can_decide_join(a.sponsor_id) then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to decide this join request' using errcode = '42501';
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
           associate_code = c.prefix || lpad(c.last_seq::text, c.pad_width, '0'), code_series = c.series, code_seq = c.last_seq,
           onboarding_status = case when a.applicant_user_id is null then 'active' else 'profile_pending' end
    where id = p_id;
    insert into public.associate_rank_history (associate_id, seq, from_rank_id, to_rank_id, reason, actor_id)
    values (p_id, 1, null, a.rank_id, 'initial', v_actor);
    perform app.issue_sponsor_code(p_id);
    perform app.notify(a.applicant_user_id, 'join_decision', 'Your application was approved',
                       'Sign in and complete your profile to activate your associate account.', 'associate', p_id, '/application',
                       'join_decision:' || p_id::text);
    return jsonb_build_object('id', p_id, 'status', 'approved');
  end if;
  if v_reason is null then
    raise exception 'SIGNATURE_INVALID: enter the reason for rejecting this request' using errcode = '22023';
  end if;
  update public.associates set approval_status = 'rejected', decided_by = v_actor, decided_at = now(), reject_reason = left(v_reason, 500),
         onboarding_status = 'rejected'
  where id = p_id;
  perform app.notify(a.applicant_user_id, 'join_decision', 'Your application was not approved', left(v_reason, 400), 'associate', p_id,
                     '/application', 'join_decision:' || p_id::text);
  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

-- ---- onboarding documents (service role only; the server stored the bytes first) -------------------------------------------------------------
create function public.rpc_save_onboarding_document(
  p_user uuid, p_document_type_id uuid, p_storage_path text, p_filename text, p_content_type text, p_size integer, p_sha256 text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a    public.associates;
  v_id uuid;
begin
  select * into a from public.associates x where x.applicant_user_id = p_user for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: application not found' using errcode = 'P0002';
  end if;
  if a.onboarding_status <> 'profile_pending' or a.status <> 'active' then
    raise exception 'SIGNATURE_CONFLICT: documents can be uploaded only after approval and before activation' using errcode = '55000';
  end if;
  if not exists (select 1 from public.master_items m where m.id = p_document_type_id and m.master_type = 'associate_document_type' and m.is_active) then
    raise exception 'SIGNATURE_INVALID: choose a valid document type' using errcode = '22023';
  end if;
  insert into public.associate_documents (associate_id, document_type_id, storage_path, original_filename, content_type, size_bytes, sha256, created_by)
  values (a.id, p_document_type_id, p_storage_path, p_filename, p_content_type, p_size, p_sha256, p_user)
  returning id into v_id;
  perform app.write_audit('associates.document_uploaded', p_user, null, 'success', 'associate_documents', v_id::text,
                          jsonb_build_object('associate_id', a.id, 'document_type_id', p_document_type_id), null, null);
  return jsonb_build_object('id', v_id);
end;
$$;

-- ---- Complete profile → activate (service role only; the server verified the session belongs to p_user) ----------------------------------
create function public.rpc_complete_onboarding(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a          public.associates;
  v_pa       uuid;
  v_fee      numeric := app.setting_num('associates.joining_fee_amount', 0);
  v_missing  text;
  v_addr     text := nullif(btrim(coalesce(p ->> 'addressLine', '')), '');
  v_city     text := nullif(btrim(coalesce(p ->> 'city', '')), '');
  v_state    text := nullif(btrim(coalesce(p ->> 'state', '')), '');
  v_pin      text := nullif(btrim(coalesce(p ->> 'pincode', '')), '');
  v_pan      text := upper(nullif(btrim(coalesce(p ->> 'pan', '')), ''));
  v_aadhaar  text := nullif(regexp_replace(coalesce(p ->> 'aadhaar', ''), '\s', '', 'g'), '');
  v_prof     text := nullif(btrim(coalesce(p ->> 'profession', '')), '');
  v_holder   text := nullif(btrim(coalesce(p ->> 'bankAccountHolder', '')), '');
  v_acct     text := nullif(btrim(coalesce(p ->> 'bankAccountNumber', '')), '');
  v_ifsc     text := upper(nullif(btrim(coalesce(p ->> 'bankIfsc', '')), ''));
  v_bank     text := nullif(btrim(coalesce(p ->> 'bankName', '')), '');
  v_dob      date := nullif(p ->> 'dateOfBirth', '')::date;
  v_nname    text := nullif(btrim(coalesce(p ->> 'nomineeName', '')), '');
  v_nrel     text := nullif(btrim(coalesce(p ->> 'nomineeRelationship', '')), '');
  v_nphone   text := nullif(btrim(coalesce(p ->> 'nomineePhone', '')), '');
  v_fmode    text := nullif(btrim(coalesce(p ->> 'feeMode', '')), '');
  v_fref     text := nullif(btrim(coalesce(p ->> 'feeReference', '')), '');
  v_fdate    date := nullif(p ->> 'feePaidOn', '')::date;
  v_rcpt     uuid;
begin
  select * into a from public.associates x where x.applicant_user_id = p_user for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: application not found' using errcode = 'P0002';
  end if;
  if a.onboarding_status <> 'profile_pending' or a.status <> 'active' then
    raise exception 'SIGNATURE_CONFLICT: this application cannot be completed now' using errcode = '55000';
  end if;
  if v_addr is null or v_city is null or v_state is null or v_pin is null then
    raise exception 'SIGNATURE_INVALID: enter your full address, city, state and PIN code' using errcode = '22023';
  end if;
  if v_pan is null or v_aadhaar is null then
    raise exception 'SIGNATURE_INVALID: enter your PAN and Aadhaar number' using errcode = '22023';
  end if;
  if v_holder is null or v_acct is null or v_ifsc is null then
    raise exception 'SIGNATURE_INVALID: enter the bank account holder, account number and IFSC' using errcode = '22023';
  end if;
  if v_nname is null then
    raise exception 'SIGNATURE_INVALID: enter the nominee''s name' using errcode = '22023';
  end if;
  if v_fee > 0 and (v_fmode is null or v_fref is null or v_fdate is null) then
    raise exception 'SIGNATURE_INVALID: enter the joining fee payment mode, reference and date' using errcode = '22023';
  end if;
  select string_agg(m.label, ', ' order by m.sort_order) into v_missing
  from public.master_items m
  where m.master_type = 'associate_document_type' and m.is_active and coalesce((m.meta ->> 'required')::boolean, false)
    and not exists (select 1 from public.associate_documents d where d.associate_id = a.id and d.document_type_id = m.id);
  if v_missing is not null then
    raise exception 'SIGNATURE_INVALID: upload the required documents: %', v_missing using errcode = '22023';
  end if;
  select r.id into v_pa from public.roles r where r.name = 'Property Advisor' and not r.is_system and r.is_active and r.panel = 'advisor';
  if v_pa is null then
    raise exception 'SIGNATURE_INVALID: activation is not available right now (advisor role missing)' using errcode = '22023';
  end if;

  insert into public.associate_profiles (associate_id, date_of_birth, address_line, city, state, pincode,
                                         bank_account_holder, bank_account_number, bank_ifsc, bank_name)
  values (a.id, v_dob, v_addr, v_city, v_state, v_pin, v_holder, v_acct, v_ifsc, v_bank)
  on conflict (associate_id) do update set
    date_of_birth = coalesce(excluded.date_of_birth, public.associate_profiles.date_of_birth),
    address_line = excluded.address_line, city = excluded.city, state = excluded.state, pincode = excluded.pincode,
    bank_account_holder = excluded.bank_account_holder,
    bank_account_number = excluded.bank_account_number, bank_ifsc = excluded.bank_ifsc, bank_name = excluded.bank_name;
  insert into public.associate_nominees (associate_id, name, relationship, phone) values (a.id, v_nname, v_nrel, v_nphone)
  on conflict (associate_id) do update set name = excluded.name, relationship = excluded.relationship, phone = excluded.phone;
  if v_fee > 0 then
    insert into public.associate_joining_fees (associate_id, amount, mode, reference, paid_on) values (a.id, v_fee, v_fmode, v_fref, v_fdate);
  end if;

  -- the login becomes a Property Advisor, then it is linked (the associates guard requires an active advisor-panel login)
  update public.users set role_id = v_pa where id = p_user;
  update public.associates set user_id = p_user, onboarding_status = 'active', profile_completed_at = now(),
         pan = v_pan, aadhaar = v_aadhaar, profession = coalesce(v_prof, profession)
  where id = a.id;

  perform app.write_audit('associates.onboarding_completed', p_user, null, 'success', 'associates', a.id::text,
                          jsonb_build_object('joining_fee', v_fee), null, null);
  for v_rcpt in select app.join_request_recipients(a.sponsor_id) loop
    perform app.notify(v_rcpt, 'join_activated', 'New associate activated', a.full_name || ' completed the profile and joined your team.',
                       'associate', a.id, '/associates/' || a.id::text, 'join_activated:' || a.id::text);
  end loop;
  return jsonb_build_object('id', a.id, 'status', 'active');
end;
$$;

-- UI helper: may the caller decide this pending request? (the database re-checks inside rpc_decide_join)
create function public.rpc_can_decide_join(p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select app.can_decide_join(a.sponsor_id) from public.associates a where a.id = p_id and a.approval_status = 'pending'), false)
$$;

-- ---- grants ---------------------------------------------------------------------------------------------------------------------------------
revoke all on function app.associates_onboarding_default() from public;
revoke all on function app.associates_onboarding_guard() from public;
revoke all on function app.associate_documents_no_change() from public;
revoke all on function app.associate_onboarding_visible(uuid) from public;
revoke all on function app.associate_visible_v2(uuid, uuid, text, uuid) from public;
revoke all on function app.can_decide_join(uuid) from public;
revoke all on function app.join_request_recipients(uuid) from public;
revoke all on function app.setting_num(text, numeric) from public;
grant execute on function app.associate_onboarding_visible(uuid) to authenticated, service_role;
grant execute on function app.associate_visible_v2(uuid, uuid, text, uuid) to authenticated, service_role;
grant execute on function app.can_decide_join(uuid) to authenticated, service_role;
revoke all on function public.rpc_join_associate_v2(text, text, text, text, date, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.rpc_save_onboarding_document(uuid, uuid, text, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.rpc_complete_onboarding(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.rpc_join_associate_v2(text, text, text, text, date, text, text, text, uuid) to service_role;
grant execute on function public.rpc_save_onboarding_document(uuid, uuid, text, text, text, integer, text) to service_role;
grant execute on function public.rpc_complete_onboarding(uuid, jsonb) to service_role;
revoke all on function public.rpc_can_decide_join(uuid) from public, anon;
grant execute on function public.rpc_can_decide_join(uuid) to authenticated;
