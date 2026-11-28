-- SIGNATURE · Week 2 / Milestone 6 — Customers, nominees and KYC document metadata.
-- Refs: FR-CRM-001..005, SRS Table 20 (`customers`, `customer_documents`, `nominees`), Table 9 ("Customer CRM"), Table 14 P08/P09,
--       §14 (Customers API), SEC-05 (private storage, time-limited signed links). FR-CRM-006 (follow-ups) is NOT built (Open Item 10).
-- Only SRS-supported structure is modelled; every unspecified detail (contact fields, nominee fields, duplicate rules, KYC
-- verification, document types, size/type policy) is listed in docs/WEEK_2_CUSTOMERS_KYC.md and CLIENT_DECISIONS_REQUIRED.md.
-- No booking / payment / associate column exists on customers. Binary files are NEVER stored in PostgreSQL: only metadata and an
-- internal storage key; the bytes live in the private Supabase Storage bucket `kyc-documents`.

-- ---- customers (Table 20: name, contact, gst (optional), source) -----------------------------------------
-- DUPLICATES: the SRS defines no uniqueness rule for customers. Deliberately NO unique constraint on name, phone or email.
create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (name = btrim(name) and length(name) between 1 and 120),
  -- "contact details" (FR-CRM-001) are not itemised by the SRS; neutral optional fields, no format rules on phone.
  phone       text check (phone is null or (phone = btrim(phone) and length(phone) between 1 and 30)),
  email       text check (email is null or (email = btrim(email) and length(email) between 3 and 254 and email like '%_@_%')),
  address     text check (address is null or (address = btrim(address) and length(address) between 1 and 500)),
  gst         text check (gst is null or (gst = btrim(gst) and length(gst) between 1 and 20)),   -- optional, never blocks (FR-CRM-003)
  -- FR-CRM-005: "Customer Source is recorded for each customer", values come from the customer_source master.
  source_id   uuid not null references public.master_items (id) on delete restrict,
  -- Customer login relationship (FR-ROL-004 / FR-CPT-001): which application user IS this customer. Nullable; NOT created
  -- automatically (timing of customer logins is an open client decision).
  user_id     uuid unique references public.users (id) on delete restrict,
  created_by  uuid references public.users (id) on delete restrict,
  updated_by  uuid references public.users (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index customers_name_idx on public.customers (lower(name), id);
create index customers_source_idx on public.customers (source_id);

-- ---- nominees (Table 20: "nominee details" -> customer). Fields are NOT defined by the SRS: only a name is required. ----
create table public.nominees (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references public.customers (id) on delete restrict,
  name          text not null check (name = btrim(name) and length(name) between 1 and 120),
  relationship  text check (relationship is null or (relationship = btrim(relationship) and length(relationship) between 1 and 60)),
  phone         text check (phone is null or (phone = btrim(phone) and length(phone) between 1 and 30)),
  created_by    uuid references public.users (id) on delete restrict,
  updated_by    uuid references public.users (id) on delete restrict,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index nominees_customer_idx on public.nominees (customer_id);

-- ---- customer_documents (Table 20: doc type, file). APPEND-ONLY metadata; the SRS defines no replace/remove/verify flow. ----
create table public.customer_documents (
  id                uuid primary key default gen_random_uuid(),
  customer_id       uuid not null references public.customers (id) on delete restrict,
  document_type_id  uuid not null references public.master_items (id) on delete restrict,   -- must be a document_type master item
  -- Internal storage key (never returned to the browser, never a public URL). Must live under THIS customer's prefix, so a
  -- forged key cannot point at another customer's object.
  storage_path      text not null unique,
  original_filename text not null check (length(original_filename) between 1 and 150),    -- display only; never used as a path
  content_type      text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png')),   -- technical allowlist
  size_bytes        bigint not null check (size_bytes > 0),
  sha256            text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_by        uuid references public.users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  check (storage_path ~ ('^customers/' || customer_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$'))
);
create index customer_documents_customer_idx on public.customer_documents (customer_id, created_at desc);

-- ---- guards -----------------------------------------------------------------------------------------------
create function app.customers_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ok boolean;
  v_panel text;
begin
  if tg_op = 'INSERT' or new.source_id is distinct from old.source_id then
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
    -- Linking grants access to this customer's data, so only a Super Admin (or the server) may do it.
    if auth.uid() is not null and not app.is_super_admin() then
      raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link a customer login' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create function app.customer_documents_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_ok boolean;
begin
  select (m.master_type = 'document_type' and m.is_active) into v_ok from public.master_items m where m.id = new.document_type_id;
  if not coalesce(v_ok, false) then
    raise exception 'SIGNATURE_INVALID: document type must be an active Document Type' using errcode = '22023';
  end if;
  -- The uploader is whoever is signed in; it cannot be supplied by the client.
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

create function app.deny_document_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: KYC document records cannot be changed or removed' using errcode = '42501';
end;
$$;

create trigger customers_a_guard before insert or update on public.customers for each row execute function app.customers_guard();
create trigger customers_touch before update on public.customers for each row execute function app.touch_updated_at();
create trigger customers_stamp before insert or update on public.customers for each row execute function app.stamp_actor();
create trigger nominees_touch before update on public.nominees for each row execute function app.touch_updated_at();
create trigger nominees_stamp before insert or update on public.nominees for each row execute function app.stamp_actor();
create trigger customer_documents_a_guard before insert on public.customer_documents for each row execute function app.customer_documents_guard();
create trigger customer_documents_no_change before update or delete on public.customer_documents for each row execute function app.deny_document_change();

-- ---- audit: row-change triggers; document rows REDACT the internal storage key ---------------------------------------
-- Optional 2nd trigger argument = comma-separated columns whose VALUES are replaced by "[redacted]" in before/after.
create or replace function app.audit_row_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor    uuid := auth.uid();
  v_old      jsonb;
  v_new      jsonb;
  v_before   jsonb;
  v_after    jsonb;
  v_src      jsonb;
  v_pk       text;
  v_login    text;
  v_col      text;
  v_noise    text[] := array['updated_at', 'updated_by'];
begin
  if v_actor is null then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_src := coalesce(v_new, v_old);

  select string_agg(v_src ->> btrim(c), ':' order by ord) into v_pk
  from unnest(string_to_array(tg_argv[0], ',')) with ordinality as t(c, ord);

  if tg_nargs > 1 then
    foreach v_col in array string_to_array(tg_argv[1], ',') loop
      v_col := btrim(v_col);
      if v_old is not null and v_old ? v_col then v_old := jsonb_set(v_old, array[v_col], '"[redacted]"'::jsonb); end if;
      if v_new is not null and v_new ? v_col then v_new := jsonb_set(v_new, array[v_col], '"[redacted]"'::jsonb); end if;
    end loop;
  end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(key, v_old -> key), jsonb_object_agg(key, v_new -> key)
      into v_before, v_after
    from jsonb_object_keys(v_new) as key
    where (v_old -> key) is distinct from (v_new -> key) and key <> all (v_noise);
    if v_after is null then
      return new;  -- only bookkeeping columns changed
    end if;
  elsif tg_op = 'INSERT' then
    v_after := v_new;
  else
    v_before := v_old;
  end if;

  select u.user_id::text into v_login from public.users u where u.id = v_actor;

  insert into public.audit_logs (actor_id, actor_login, action, entity_type, entity_id, before, after)
  values (
    v_actor, v_login,
    tg_table_name || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    tg_table_name, v_pk, v_before, v_after
  );

  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create trigger customers_audit after insert or update on public.customers for each row execute function app.audit_row_change('id');
create trigger nominees_audit after insert or update on public.nominees for each row execute function app.audit_row_change('id');
create trigger customer_documents_audit after insert on public.customer_documents for each row execute function app.audit_row_change('id', 'storage_path');

-- Explicit audit for ACCESSING a KYC document (a signed link was issued). Service-role only; never records the link itself.
create or replace function app.write_audit(
  p_action text, p_actor uuid, p_login text, p_outcome text,
  p_entity_type text, p_entity_id text, p_meta jsonb, p_ip inet, p_ua text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_action not in (
    'auth.login_success', 'auth.login_failed', 'auth.logout', 'auth.password_changed', 'auth.password_reset',
    'auth.account_locked', 'auth.account_unlocked', 'auth.session_expired',
    'users.deactivated', 'users.reactivated',
    'customer_documents.accessed'
  ) then
    raise exception 'SIGNATURE_INVALID: unsupported audit action %', p_action using errcode = '22023';
  end if;
  if p_outcome not in ('success', 'failure') then
    raise exception 'SIGNATURE_INVALID: bad audit outcome' using errcode = '22023';
  end if;
  if p_meta is not null and p_meta::text ~* '"[^"]*(password|passwd|pwd|token|secret|api_?key|url|path)[^"]*"\s*:' then
    raise exception 'SIGNATURE_INVALID: audit metadata must not contain credentials, links or storage paths' using errcode = '22023';
  end if;

  insert into public.audit_logs (actor_id, actor_login, action, entity_type, entity_id, outcome, after, ip, user_agent)
  values (
    p_actor,
    nullif(left(regexp_replace(coalesce(p_login, ''), '[^A-Za-z0-9._@-]', '', 'g'), 64), ''),
    p_action, p_entity_type, p_entity_id, p_outcome, p_meta, p_ip, left(p_ua, 200)
  );
end;
$$;

create function public.rpc_audit_document_access(p_actor uuid, p_customer_id uuid, p_document_id uuid, p_ip inet, p_ua text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_login text;
begin
  select u.user_id::text into v_login from public.users u where u.id = p_actor;
  perform app.write_audit('customer_documents.accessed', p_actor, v_login, 'success', 'customer_documents', p_document_id::text,
                          jsonb_build_object('customer_id', p_customer_id), p_ip, p_ua);
end;
$$;
revoke all on function public.rpc_audit_document_access(uuid, uuid, uuid, inet, text) from public;
grant execute on function public.rpc_audit_document_access(uuid, uuid, uuid, inet, text) to service_role;

-- ---- summaries (security_invoker: the caller's RLS applies) ---------------------------------------------
-- "KYC summary": how many documents a customer has and when the latest was added. NO "KYC complete" status exists: the SRS
-- defines no verification rule and the required document types are not yet configured.
create view public.customer_kyc_summary with (security_invoker = true) as
  select c.id as customer_id, count(d.id)::integer as document_count, max(d.created_at) as last_uploaded_at
  from public.customers c left join public.customer_documents d on d.customer_id = c.id
  group by c.id;

-- ---- RLS (default deny) ----------------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.nominees enable row level security;
alter table public.customer_documents enable row level security;

-- Data scope (FR-ROL-003 foundation, no hierarchy): `all` sees everyone; `own` sees ONLY the customer record linked to the
-- caller's own login (Customer "Own profile"); every other scope — including self_downline and the Advisor's "own customers",
-- which needs the booking/associate relationship — FAILS CLOSED until those exist.
create policy customers_select on public.customers for select to authenticated
  using (app.has_permission('customers', 'view') and app.row_in_scope('customers', user_id));
create policy customers_insert on public.customers for insert to authenticated
  with check (app.has_permission('customers', 'add') and app.data_scope('customers') = 'all');
create policy customers_update on public.customers for update to authenticated
  using (app.has_permission('customers', 'edit') and app.row_in_scope('customers', user_id))
  with check (app.has_permission('customers', 'edit') and app.row_in_scope('customers', user_id));
-- no DELETE: customers are never deleted (no Delete button in Table 14 P08).

-- Children inherit visibility from the parent customer through the caller's own RLS (subquery on customers).
create policy nominees_select on public.nominees for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id));
create policy nominees_insert on public.nominees for insert to authenticated
  with check (app.has_permission('customers', 'edit') and exists (select 1 from public.customers c where c.id = customer_id));
create policy nominees_update on public.nominees for update to authenticated
  using (app.has_permission('customers', 'edit') and exists (select 1 from public.customers c where c.id = customer_id))
  with check (app.has_permission('customers', 'edit') and exists (select 1 from public.customers c where c.id = customer_id));

create policy customer_documents_select on public.customer_documents for select to authenticated
  using (exists (select 1 from public.customers c where c.id = customer_id));
-- "Upload KYC (Add)" (Table 14 P09): uploading needs the Add permission on customers.
create policy customer_documents_insert on public.customer_documents for insert to authenticated
  with check (app.has_permission('customers', 'add') and exists (select 1 from public.customers c where c.id = customer_id));

grant select, insert, update on public.customers to authenticated;
grant select, insert, update on public.nominees to authenticated;
grant select, insert on public.customer_documents to authenticated;       -- no UPDATE / DELETE privilege
grant select on public.customer_kyc_summary to authenticated;

-- ---- private storage bucket -----------------------------------------------------------------------------
-- Only where Supabase Storage exists. PUBLIC = false; size and MIME limits are TECHNICAL safeguards (not client rules).
-- storage.objects keeps Supabase's default (RLS on, no policies => no access for anon/authenticated): ALL file access goes
-- through the Next.js server with the service role after an application-level authorisation check.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('kyc-documents', 'kyc-documents', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png'])
    on conflict (id) do update
      set public = false, file_size_limit = 5242880, allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];
  end if;
end $$;

-- The `customers` permission module (Table 9 "Customer CRM") now ships.
update public.permission_modules set released = true where key = 'customers';
