-- SIGNATURE · Week 3 / Sub-milestone 3B — Money receipts.
-- Refs: FR-ACC-003 (uniquely numbered PDF money receipt for every payment, linked per Fig. 6 / Fig. 10 "Financial Transaction
--       Linkage"), SEC-05 (receipts in PRIVATE storage, time-limited signed links), SEC-09, SEC-13 (receipts never deleted),
--       Table 14 P20, §14 GET /receipts/{id}/pdf, docs/WEEK_3_FINANCE_PLAN.md (approved plan, 3B).
-- UNRESOLVED CLIENT DECISION CD-5: the receipt NUMBER FORMAT. This migration ships a clearly flagged DEV PLACEHOLDER
--   ("DEV-RCPT-000001") in `receipt_counters`; it is NOT a final or legal numbering format. Replacing it affects new receipts
--   only: every issued receipt stores its own formatted number and the scheme that produced it, so history is never rewritten.
-- NOT here: reversals (CD-11), tax/GST fields, EMI, cancellation/refund, gateway. 3A payments/ledger rows are not modified.

-- ---- payments: lets a receipt carry a (payment, booking, customer, amount) tuple the DATABASE proves consistent ------------
alter table public.payments add constraint payments_receipt_ref_key unique (id, booking_id, customer_id, amount);

-- ---- numbering: concurrency-safe counter (allocated INSIDE the payment transaction) -------------------------------------------
-- A row lock on the counter serialises allocation; the increment commits or rolls back with the payment/receipt, so a failed
-- transaction consumes no number. (Numbers of COMMITTED receipts are therefore contiguous under normal operation; this is not
-- claimed as a legal gapless guarantee — CD-5 may impose its own rules.)
create table public.receipt_counters (
  series          text primary key check (series ~ '^[a-z][a-z0-9_]*$'),
  prefix          text not null check (length(prefix) <= 20),
  pad_width       smallint not null check (pad_width between 1 and 12),
  scheme          text not null check (scheme ~ '^[a-z][a-z0-9_-]*$'),
  last_seq        bigint not null default 0 check (last_seq >= 0),
  is_placeholder  boolean not null default false,
  description     text
);
insert into public.receipt_counters (series, prefix, pad_width, scheme, is_placeholder, description) values
  ('default', 'DEV-RCPT-', 6, 'dev-placeholder-v1', true,
   'DEV PLACEHOLDER - AWAITING CLIENT CONFIRMATION (CD-5). Not a final or legal receipt numbering format. Changing it affects NEW receipts only.');

-- ---- receipts (one canonical receipt per payment) ---------------------------------------------------------------------------
create table public.receipts (
  id               uuid primary key default gen_random_uuid(),
  payment_id       uuid not null,
  booking_id       uuid not null,
  customer_id      uuid not null,
  amount           numeric(14,2) not null check (amount > 0),
  receipt_series   text not null references public.receipt_counters (series) on delete restrict,
  receipt_seq      bigint not null check (receipt_seq > 0),
  receipt_no       text not null check (receipt_no = btrim(receipt_no) and length(receipt_no) between 1 and 40),
  numbering_scheme text not null,
  -- 'payment'  = issued atomically with the payment (every payment recorded after 3B)
  -- 'backfill' = issued afterwards, on request, for a payment recorded BEFORE receipts existed; its snapshot is assembled from
  --              the records as they are at issue time (the payment itself is immutable).
  origin           text not null check (origin in ('payment', 'backfill')),
  -- Immutable snapshot of the Fig. 6 linkage fields (project, plot, customer, associate, payment type, amount, payment mode,
  -- txn reference, date, collected by). The PDF is rendered from THIS, never from current rows.
  snapshot         jsonb not null check (
    jsonb_typeof(snapshot) = 'object'
    and snapshot ?& array['schema_version','payment_id','project','plot_no','customer','associate','payment_type','payment_mode',
                          'amount','txn_ref','payment_date','collected_by']
  ),
  issued_at        timestamptz not null default now(),
  issued_by        uuid not null references public.users (id) on delete restrict,
  foreign key (payment_id, booking_id, customer_id, amount)
    references public.payments (id, booking_id, customer_id, amount) on delete restrict
);
create unique index receipts_payment_idx on public.receipts (payment_id);              -- ONE receipt per payment (database level)
create unique index receipts_no_idx on public.receipts (receipt_no);                    -- unique number
create unique index receipts_series_seq_idx on public.receipts (receipt_series, receipt_seq);
create index receipts_customer_idx on public.receipts (customer_id, issued_at desc);
create index receipts_booking_idx on public.receipts (booking_id);

-- The persisted PDF (SEC-05: private storage). Metadata only; the bytes live in the private bucket `receipts`. Written by the
-- server (service role) after rendering from the snapshot; one row per receipt.
create table public.receipt_documents (
  id            uuid primary key default gen_random_uuid(),
  receipt_id    uuid not null unique references public.receipts (id) on delete restrict,
  storage_path  text not null unique,
  size_bytes    bigint not null check (size_bytes > 0),
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz not null default now()
);

-- ---- snapshot builder ------------------------------------------------------------------------------------------------------
-- Fields come from the SRS (Fig. 6): project, plot no., customer, associate, payment type, amount, payment mode, txn reference,
-- receipt no. (stored on the receipt row), date, collected by. `associate` is JSON null: the associate/team tables do not exist
-- before Week 4 and nothing is invented. No GST / tax / legal fields exist. `amount` is exact decimal TEXT (never a float).
create function app.build_receipt_snapshot(p_payment_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'schema_version', 1,
    'payment_id', p.id,
    'booking_id', p.booking_id,
    'customer_id', p.customer_id,
    'project', pr.name,
    'plot_no', pl.plot_no,
    'customer', c.name,
    'associate', null,
    'payment_type', t.label,
    'payment_mode', m.label,
    'amount', p.amount::text,
    'txn_ref', p.txn_ref,
    'payment_date', p.payment_date::text,
    'collected_by', u.full_name,
    'collected_by_user_id', u.user_id
  )
  from public.payments p
  join public.bookings b on b.id = p.booking_id
  join public.plots pl on pl.id = b.plot_id
  join public.projects pr on pr.id = pl.project_id
  join public.customers c on c.id = p.customer_id
  join public.master_items t on t.id = p.payment_type_id
  join public.master_items m on m.id = p.payment_mode_id
  join public.users u on u.id = p.collected_by
  where p.id = p_payment_id
$$;

-- ---- guards (immutability + consistency) ---------------------------------------------------------------------------------------
create function app.receipts_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.snapshot ->> 'payment_id')::uuid is distinct from new.payment_id
     or (new.snapshot ->> 'amount')::numeric is distinct from new.amount then
    raise exception 'SIGNATURE_INVALID: the receipt snapshot must match its payment' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger receipts_a_guard before insert on public.receipts for each row execute function app.receipts_guard();

-- Receipts, their documents and the counter are append-only for EVERY writer (owner and service role included) —
-- except the counter, which only its allocation statement may advance (see app.issue_receipt).
create trigger receipts_no_change before update or delete on public.receipts for each row execute function app.deny_financial_change();
create trigger receipts_no_truncate before truncate on public.receipts for each statement execute function app.deny_financial_change();
create trigger receipt_documents_no_change before update or delete on public.receipt_documents for each row execute function app.deny_financial_change();
create trigger receipt_documents_no_truncate before truncate on public.receipt_documents for each statement execute function app.deny_financial_change();

create function app.receipt_counters_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: the receipt counter cannot be removed' using errcode = '42501';
  end if;
  if new.last_seq < old.last_seq or new.series is distinct from old.series then
    raise exception 'SIGNATURE_INVALID: the receipt counter can only move forward' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger receipt_counters_guard before update or delete on public.receipt_counters for each row execute function app.receipt_counters_guard();
create trigger receipt_counters_no_truncate before truncate on public.receipt_counters for each statement execute function app.deny_financial_change();

-- Audit (established row-change convention): receipts.created. Same transaction as the receipt, so a rolled-back payment leaves no event.
create trigger receipts_audit after insert on public.receipts for each row execute function app.audit_row_change('id');

-- From now on a NEW payment cannot be committed without its canonical receipt. (Fires only for rows inserted from now on; the
-- payments recorded before 3B are untouched and get a receipt only through the explicit rpc_issue_receipt path below.)
create function app.payment_requires_receipt() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.receipts r where r.payment_id = new.id) then
    raise exception 'SIGNATURE_INVALID: a payment must have its receipt' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger payments_receipt_required after insert on public.payments
  deferrable initially deferred for each row execute function app.payment_requires_receipt();

-- ---- issuance: ONE idempotent, concurrency-safe function used by both entry points ----------------------------------------------
create function app.issue_receipt(p_payment_id uuid, p_origin text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p  public.payments;
  r  public.receipts;
  c  public.receipt_counters;
begin
  select * into p from public.payments x where x.id = p_payment_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: payment not found' using errcode = 'P0002';
  end if;
  -- Serialise issuance for THIS payment first, so a concurrent duplicate never allocates (and wastes) a number.
  perform pg_advisory_xact_lock(hashtextextended('receipt:' || p_payment_id::text, 0));
  select * into r from public.receipts x where x.payment_id = p_payment_id;
  if found then
    return jsonb_build_object('id', r.id, 'receipt_no', r.receipt_no, 'created', false);
  end if;

  update public.receipt_counters set last_seq = last_seq + 1 where series = 'default' returning * into c;
  if not found then
    raise exception 'SIGNATURE_INVALID: receipt numbering is not configured' using errcode = '22023';
  end if;

  insert into public.receipts (payment_id, booking_id, customer_id, amount, receipt_series, receipt_seq, receipt_no,
                               numbering_scheme, origin, snapshot, issued_by)
  values (p.id, p.booking_id, p.customer_id, p.amount, c.series, c.last_seq, c.prefix || lpad(c.last_seq::text, c.pad_width, '0'),
          c.scheme, p_origin, app.build_receipt_snapshot(p.id), auth.uid())
  returning * into r;
  return jsonb_build_object('id', r.id, 'receipt_no', r.receipt_no, 'created', true);
end;
$$;
revoke all on function app.issue_receipt(uuid, text) from public;

-- ---- rpc_record_payment: 3A behaviour preserved + the receipt, in the SAME transaction -----------------------------------------
-- (CREATE OR REPLACE of the 3A function; every 3A rule is unchanged. New: payment -> ledger entry -> receipt, or nothing.)
-- A replay returns the ORIGINAL payment and its EXISTING receipt (null for a pre-3B payment) without allocating a number.
create or replace function public.rpc_record_payment(
  p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid,
  p_txn_ref text, p_payment_date date, p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  b        public.bookings;
  v_ref    text := nullif(btrim(coalesce(p_txn_ref, '')), '');
  v_id     uuid;
  e        public.payments;
  v_rc     jsonb;
  rc       public.receipts;
begin
  if v_actor is null or not app.has_permission('accounts', 'add') or coalesce(app.data_scope('accounts'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to record payments' using errcode = '42501';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.has_permission('bookings', 'view') or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_customer_id is null or b.customer_id <> p_customer_id then
    raise exception 'SIGNATURE_INVALID: the customer does not match the booking' using errcode = '22023';
  end if;

  if p_idempotency_key is null then
    raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'SIGNATURE_INVALID: the amount must be greater than zero' using errcode = '22023';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'SIGNATURE_INVALID: the amount can have at most 2 decimal places' using errcode = '22023';
  end if;
  if p_amount > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the amount is too large' using errcode = '22023';
  end if;
  if p_payment_date is null then
    raise exception 'SIGNATURE_INVALID: the payment date is required' using errcode = '22023';
  end if;
  if v_ref is not null and length(v_ref) > 100 then
    raise exception 'SIGNATURE_INVALID: the transaction reference is too long' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.payments x where x.collected_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if e.booking_id = p_booking_id and e.customer_id = p_customer_id and e.amount = p_amount
       and e.payment_type_id = p_payment_type_id and e.payment_mode_id = p_payment_mode_id
       and e.txn_ref is not distinct from v_ref and e.payment_date = p_payment_date then
      select * into rc from public.receipts x where x.payment_id = e.id;
      return jsonb_build_object('id', e.id, 'replayed', true, 'receipt_id', rc.id, 'receipt_no', rc.receipt_no);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different payment' using errcode = '55000';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id for share;
  if b.status <> 'booked' then
    raise exception 'SIGNATURE_CONFLICT: payments can only be recorded against a confirmed (booked) booking; this one is %', b.status using errcode = '55000';
  end if;

  insert into public.payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, txn_ref, payment_date, idempotency_key, collected_by)
  values (p_booking_id, p_customer_id, p_amount, p_payment_type_id, p_payment_mode_id, v_ref, p_payment_date, p_idempotency_key, v_actor)
  returning id into v_id;

  insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
  values (p_customer_id, p_booking_id, 'payment', p_amount, 'payment', v_id, v_actor);

  v_rc := app.issue_receipt(v_id, 'payment');   -- any failure here rolls back the payment AND the ledger entry

  return jsonb_build_object('id', v_id, 'replayed', false, 'receipt_id', v_rc ->> 'id', 'receipt_no', v_rc ->> 'receipt_no');
end;
$$;

-- ---- issuing a receipt for a payment recorded BEFORE receipts existed (explicit, authorised, idempotent) ---------------------------
-- P20 "Generate Receipt (Add)". Same permission as recording a payment. Returns the existing receipt if there already is one.
create function public.rpc_issue_receipt(p_payment_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p public.payments;
  v jsonb;
begin
  if auth.uid() is null or not app.has_permission('accounts', 'add') or coalesce(app.data_scope('accounts'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to issue receipts' using errcode = '42501';
  end if;
  select * into p from public.payments x where x.id = p_payment_id;
  if not found or not app.has_permission('accounts', 'view') or not app.customer_in_accounts_scope(p.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: payment not found' using errcode = 'P0002';
  end if;
  v := app.issue_receipt(p_payment_id, 'backfill');
  return jsonb_build_object('id', v ->> 'id', 'receipt_no', v ->> 'receipt_no', 'replayed', not (v ->> 'created')::boolean);
end;
$$;

-- ---- server-only housekeeping (service role): register the stored PDF, audit access ---------------------------------------------
create function public.rpc_register_receipt_document(p_receipt_id uuid, p_path text, p_size bigint, p_sha256 text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r public.receipts;
  d public.receipt_documents;
  v_expected text;
begin
  select * into r from public.receipts x where x.id = p_receipt_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: receipt not found' using errcode = 'P0002';
  end if;
  -- The key is derived from the receipt itself; a caller cannot point a receipt at another object.
  v_expected := 'receipts/' || r.customer_id::text || '/' || r.id::text || '.pdf';
  if p_path is distinct from v_expected then
    raise exception 'SIGNATURE_INVALID: unexpected storage key' using errcode = '22023';
  end if;
  insert into public.receipt_documents (receipt_id, storage_path, size_bytes, sha256)
  values (r.id, p_path, p_size, p_sha256)
  on conflict (receipt_id) do nothing
  returning * into d;
  if not found then
    select * into d from public.receipt_documents x where x.receipt_id = r.id;
  end if;
  return jsonb_build_object('id', d.id, 'sha256', d.sha256);
end;
$$;

-- 'receipts.accessed' joins the explicit audit events (a signed link was issued); never records the link or the storage key.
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
    'customer_documents.accessed',
    'receipts.accessed'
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

create function public.rpc_audit_receipt_access(p_actor uuid, p_receipt_id uuid, p_ip inet, p_ua text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_login text;
begin
  select u.user_id::text into v_login from public.users u where u.id = p_actor;
  perform app.write_audit('receipts.accessed', p_actor, v_login, 'success', 'receipts', p_receipt_id::text,
                          jsonb_build_object('receipt_id', p_receipt_id), p_ip, p_ua);
end;
$$;

revoke all on function public.rpc_issue_receipt(uuid) from public;
grant execute on function public.rpc_issue_receipt(uuid) to authenticated;
revoke all on function public.rpc_register_receipt_document(uuid, text, bigint, text) from public;
grant execute on function public.rpc_register_receipt_document(uuid, text, bigint, text) to service_role;
revoke all on function public.rpc_audit_receipt_access(uuid, uuid, inet, text) from public;
grant execute on function public.rpc_audit_receipt_access(uuid, uuid, inet, text) to service_role;

-- ---- RLS (default deny) -----------------------------------------------------------------------------------------------------------
alter table public.receipts enable row level security;
alter table public.receipt_documents enable row level security;
alter table public.receipt_counters enable row level security;

-- Same visibility as payments: accounts.view + scope all / own (customer's linked login); anything else fails closed.
create policy receipts_select on public.receipts for select to authenticated
  using (app.has_permission('accounts', 'view') and app.customer_in_accounts_scope(customer_id));
create policy receipt_documents_select on public.receipt_documents for select to authenticated
  using (exists (select 1 from public.receipts r where r.id = receipt_id));
-- receipt_counters: RLS on and NO policy / NO grant -> invisible to every end user.

grant select on public.receipts, public.receipt_documents to authenticated;     -- SELECT only: no INSERT / UPDATE / DELETE

-- ---- private storage bucket -----------------------------------------------------------------------------------------------------
-- Only where Supabase Storage exists. PUBLIC = false. storage.objects keeps Supabase's default (no policies => no browser access):
-- every file access goes through the Next.js server after an application-level authorisation check (like KYC documents).
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('receipts', 'receipts', false, 2097152, array['application/pdf'])
    on conflict (id) do update
      set public = false, file_size_limit = 2097152, allowed_mime_types = array['application/pdf'];
  end if;
end $$;
