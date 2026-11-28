-- SIGNATURE · UAT fixes — identity fields (Profession / Aadhaar / PAN) on associates and customers; optional Customer Source.
--
-- * associates.profession: fixed list (PLACEHOLDER – client to confirm; mirrored by PROFESSIONS in src/lib/associates.ts).
-- * associates / customers .aadhaar: 12 digits, first 2-9 (the Verhoeff check digit is verified by the API before it reaches the database).
-- * associates / customers .pan: AAAAA9999A.
-- * GSTIN format is enforced by the API (zod) for new input only: a database CHECK would break updates of legacy free-text GST rows.
-- * customers.source_id becomes OPTIONAL: a customer added from the Add Associate booking section has no Customer Source (UAT request).
--   When a source IS given it must still be an active Customer Source.
-- * rpc_set_associate_identity: the one write path for the three new associate columns (add or edit permission, scope 'all').

-- ---- associates ---------------------------------------------------------------------------------------------------------------------
alter table public.associates
  add column profession text,
  add column aadhaar text,
  add column pan text;
alter table public.associates
  add constraint associates_profession_check check (profession is null or profession in (
    'Salaried', 'Business', 'Self-employed', 'Professional', 'Real-estate agent', 'Retired', 'Homemaker', 'Student', 'Other')),
  add constraint associates_aadhaar_check check (aadhaar is null or aadhaar ~ '^[2-9][0-9]{11}$'),
  add constraint associates_pan_check check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');

-- ---- customers ----------------------------------------------------------------------------------------------------------------------
alter table public.customers
  add column aadhaar text,
  add column pan text;
alter table public.customers
  add constraint customers_aadhaar_check check (aadhaar is null or aadhaar ~ '^[2-9][0-9]{11}$'),
  add constraint customers_pan_check check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');
alter table public.customers alter column source_id drop not null;

-- Same guard as 20261011100000_customers_kyc.sql; the source check now runs only when a source is given.
create or replace function app.customers_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ok boolean;
  v_panel text;
begin
  if new.source_id is not null and (tg_op = 'INSERT' or new.source_id is distinct from old.source_id) then
    select (m.master_type = 'customer_source' and m.is_active) into v_ok from public.master_items m where m.id = new.source_id;
    if not coalesce(v_ok, false) then
      raise exception 'SIGNATURE_INVALID: customer source must be an active Customer Source' using errcode = '22023';
    end if;
  end if;

  if (tg_op = 'INSERT' and new.user_id is not null) or (tg_op = 'UPDATE' and new.user_id is distinct from old.user_id) then
    if new.user_id is not null then
      select r.panel into v_panel from public.users u join public.roles r on r.id = u.role_id where u.id = new.user_id;
      if v_panel is distinct from 'customer' then
        raise exception 'SIGNATURE_INVALID: only a user in the customer panel can be linked to a customer record' using errcode = '22023';
      end if;
    end if;
    if auth.uid() is not null and not app.is_super_admin() then
      raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link a customer login' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- ---- write path for the associate identity columns -----------------------------------------------------------------------------------
create function public.rpc_set_associate_identity(p_id uuid, p_profession text, p_aadhaar text, p_pan text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  a        public.associates;
  v_prof   text := nullif(btrim(coalesce(p_profession, '')), '');
  v_aadhaar text := nullif(regexp_replace(coalesce(p_aadhaar, ''), '\s', '', 'g'), '');
  v_pan    text := nullif(upper(btrim(coalesce(p_pan, ''))), '');
begin
  if auth.uid() is null
     or not (app.has_permission('associates', 'add') or app.has_permission('associates', 'edit'))
     or coalesce(app.data_scope('associates'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to edit associates' using errcode = '42501';
  end if;
  select * into a from public.associates x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: associate not found' using errcode = 'P0002';
  end if;
  if a.approval_status = 'rejected' then
    raise exception 'SIGNATURE_CONFLICT: a rejected associate cannot be edited' using errcode = '55000';
  end if;
  update public.associates set profession = v_prof, aadhaar = v_aadhaar, pan = v_pan where id = p_id;
  return jsonb_build_object('id', p_id);
end;
$$;
revoke all on function public.rpc_set_associate_identity(uuid, text, text, text) from public, anon;
grant execute on function public.rpc_set_associate_identity(uuid, text, text, text) to authenticated;
