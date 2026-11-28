-- SIGNATURE · Week 3 / Sub-milestone 3A — Manual payments and the customer ledger foundation.
-- Refs: FR-ACC-002 (debit/credit ledger), FR-ACC-007 (manual entry), Table 14 P15/P21, Table 20 (`payments`, `ledger_entries`),
--       SEC-09 (financial entries audited), SEC-13 (financial integrity: nothing deleted, corrections by reversal),
--       docs/WEEK_3_FINANCE_PLAN.md (approved plan, sub-milestone 3A).
-- DELIBERATELY NOT HERE (unresolved client decisions / later sub-milestones): total booking price and outstanding balance (CD-2),
--   overpayment rule (CD-10), reversal action (CD-11), receipts/PDF (3B), EMI (3C), cancellation/refund (3D), Razorpay (3E),
--   penalty, expenses, completion (3F). No payment mode / type VALUES are seeded (CD-4): payment_mode / payment_type masters stay empty.

-- ---- bookings: lets payments/ledger rows carry a (booking, customer) pair the DATABASE proves consistent ----------------
alter table public.bookings add constraint bookings_id_customer_key unique (id, customer_id);

-- ---- payments (Table 20: amount, mode, type, txn_ref, collected_by) ---------------------------------------------------
-- APPEND-ONLY. A payment row means money was received and recorded; it is never edited or deleted. Corrections will be
-- reversal entries (SEC-13) added by a later sub-milestone — nothing here exposes a reversal.
create table public.payments (
  id               uuid primary key default gen_random_uuid(),
  booking_id       uuid not null,
  customer_id      uuid not null,
  -- INR, exact. Scale 2 is enforced by the type AND by the function (more than 2 decimals is rejected, never rounded).
  amount           numeric(14,2) not null check (amount > 0),
  payment_type_id  uuid not null references public.master_items (id) on delete restrict,   -- must be an active payment_type master item
  payment_mode_id  uuid not null references public.master_items (id) on delete restrict,   -- must be an active payment_mode master item
  txn_ref          text check (txn_ref is null or (txn_ref = btrim(txn_ref) and length(txn_ref) between 1 and 100)),
  payment_date     date not null,
  -- 'manual' only in 3A; the gateway source is added by sub-milestone 3E with its own migration.
  source           text not null default 'manual' check (source in ('manual')),
  -- Client-generated request key (uuid). The same key can never create two payments for the same collector.
  idempotency_key  uuid not null,
  collected_by     uuid not null references public.users (id) on delete restrict,
  created_at       timestamptz not null default now(),
  foreign key (booking_id, customer_id) references public.bookings (id, customer_id) on delete restrict
);
create unique index payments_idempotency_idx on public.payments (collected_by, idempotency_key);
create index payments_booking_idx on public.payments (booking_id, created_at desc);
create index payments_customer_idx on public.payments (customer_id, payment_date desc);
create index payments_date_idx on public.payments (payment_date desc, id);

-- ---- ledger -----------------------------------------------------------------------------------------------------------
-- Which side (debit / credit) a kind of entry belongs to is NOT stated by the SRS (CD-19). It is therefore NOT baked into the
-- ledger rows: entries store a positive amount and an entry_type; this small table maps entry_type -> side, and the view below
-- applies it. Finalising the convention = updating one mapping row, with no change to any financial table or any history.
create table public.ledger_entry_types (
  entry_type      text primary key check (entry_type ~ '^[a-z][a-z_]*$'),
  side            text not null check (side in ('debit', 'credit')),
  is_placeholder  boolean not null default false,
  description     text
);
insert into public.ledger_entry_types (entry_type, side, is_placeholder, description) values
  ('payment', 'credit', true,
   'PLACEHOLDER - AWAITING CLIENT CONFIRMATION (CD-19). Customer-account view: money received from the customer is a credit. The SRS names the debit/credit columns but does not say which side a payment is on.');

create table public.ledger_entries (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null,
  booking_id    uuid not null,
  entry_type    text not null references public.ledger_entry_types (entry_type) on delete restrict,
  amount        numeric(14,2) not null check (amount > 0),
  -- What produced the entry. (source_type, source_id, leg) is unique, so posting the same source twice is impossible.
  source_type   text not null check (source_type in ('payment')),
  source_id     uuid not null,
  leg           text not null default 'main',
  posted_at     timestamptz not null default now(),
  posted_by     uuid not null references public.users (id) on delete restrict,
  foreign key (booking_id, customer_id) references public.bookings (id, customer_id) on delete restrict
);
create unique index ledger_entries_source_idx on public.ledger_entries (source_type, source_id, leg);
create index ledger_entries_customer_idx on public.ledger_entries (customer_id, posted_at, id);
create index ledger_entries_booking_idx on public.ledger_entries (booking_id);

-- ---- guards -----------------------------------------------------------------------------------------------------------
-- Master values must be of the right kind and active.
create function app.payments_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_ok boolean;
begin
  select (m.master_type = 'payment_type' and m.is_active) into v_ok from public.master_items m where m.id = new.payment_type_id;
  if not coalesce(v_ok, false) then
    raise exception 'SIGNATURE_INVALID: payment type must be an active Payment Type' using errcode = '22023';
  end if;
  select (m.master_type = 'payment_mode' and m.is_active) into v_ok from public.master_items m where m.id = new.payment_mode_id;
  if not coalesce(v_ok, false) then
    raise exception 'SIGNATURE_INVALID: payment mode must be an active Payment Mode' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger payments_a_guard before insert on public.payments for each row execute function app.payments_guard();

-- Financial history is append-only for EVERY writer, including the table owner and the service role.
create function app.deny_financial_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: financial records cannot be changed or removed (corrections are made by reversal entries)' using errcode = '42501';
end;
$$;
create trigger payments_no_change before update or delete on public.payments for each row execute function app.deny_financial_change();
create trigger payments_no_truncate before truncate on public.payments for each statement execute function app.deny_financial_change();
create trigger ledger_entries_no_change before update or delete on public.ledger_entries for each row execute function app.deny_financial_change();
create trigger ledger_entries_no_truncate before truncate on public.ledger_entries for each statement execute function app.deny_financial_change();

-- A ledger entry must describe a real payment (same booking, customer and amount) ...
create function app.ledger_matches_source() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_type = 'payment' and not exists (
    select 1 from public.payments p
    where p.id = new.source_id and p.booking_id = new.booking_id and p.customer_id = new.customer_id and p.amount = new.amount
  ) then
    raise exception 'SIGNATURE_INVALID: a ledger entry must match its payment' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger ledger_entries_a_guard before insert on public.ledger_entries for each row execute function app.ledger_matches_source();

-- ... and a payment can never be committed without its ledger entry (checked at COMMIT, so no writer can skip it).
create function app.payment_requires_ledger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.ledger_entries l where l.source_type = 'payment' and l.source_id = new.id and l.leg = 'main') then
    raise exception 'SIGNATURE_INVALID: a payment must have its ledger entry' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger payments_ledger_required after insert on public.payments
  deferrable initially deferred for each row execute function app.payment_requires_ledger();

-- Audit (established row-change convention): payments.created, ledger_entries.created. Written in the same transaction as the
-- change, so a rolled-back payment leaves no audit row.
create trigger payments_audit after insert on public.payments for each row execute function app.audit_row_change('id');
create trigger ledger_entries_audit after insert on public.ledger_entries for each row execute function app.audit_row_change('id');

-- ---- visibility ---------------------------------------------------------------------------------------------------------
-- 'all' sees every record; 'own' = records of the customer record linked to the caller's own login (Customer "own receipts");
-- every other scope (incl. the Advisor's undefined "own customers" and self_downline) FAILS CLOSED.
create function app.customer_in_accounts_scope(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('accounts')
    when 'all' then true
    when 'own' then exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
    else false
  end
$$;

-- ---- THE write path: one transaction, all or nothing --------------------------------------------------------------------
-- Returns {"id": <payment id>, "replayed": <bool>}. A repeat of the same request (same idempotency key AND same details)
-- returns the original payment and writes nothing; the same key with different details is refused.
create function public.rpc_record_payment(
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
begin
  -- 1. who: Accounts "Add"; writers need the 'all' scope (a narrower scope cannot be safely resolved -> fail closed)
  if v_actor is null or not app.has_permission('accounts', 'add') or coalesce(app.data_scope('accounts'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to record payments' using errcode = '42501';
  end if;

  -- 2. what: the booking must be visible to the caller and be a confirmed (booked) booking
  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.has_permission('bookings', 'view') or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_customer_id is null or b.customer_id <> p_customer_id then
    raise exception 'SIGNATURE_INVALID: the customer does not match the booking' using errcode = '22023';
  end if;

  -- 3. input validation (never rounds: more than 2 decimals is refused)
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

  -- 4. idempotency: serialise identical keys, then replay or refuse
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.payments x where x.collected_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if e.booking_id = p_booking_id and e.customer_id = p_customer_id and e.amount = p_amount
       and e.payment_type_id = p_payment_type_id and e.payment_mode_id = p_payment_mode_id
       and e.txn_ref is not distinct from v_ref and e.payment_date = p_payment_date then
      return jsonb_build_object('id', e.id, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different payment' using errcode = '55000';
  end if;

  -- 5. state: lock the booking so a concurrent lifecycle change cannot race the payment, then re-check status
  select * into b from public.bookings x where x.id = p_booking_id for share;
  if b.status <> 'booked' then
    raise exception 'SIGNATURE_CONFLICT: payments can only be recorded against a confirmed (booked) booking; this one is %', b.status using errcode = '55000';
  end if;

  -- 6. write: payment, then its ledger entry — same transaction; the deferred constraint proves both exist at commit
  insert into public.payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, txn_ref, payment_date, idempotency_key, collected_by)
  values (p_booking_id, p_customer_id, p_amount, p_payment_type_id, p_payment_mode_id, v_ref, p_payment_date, p_idempotency_key, v_actor)
  returning id into v_id;

  insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
  values (p_customer_id, p_booking_id, 'payment', p_amount, 'payment', v_id, v_actor);

  return jsonb_build_object('id', v_id, 'replayed', false);
end;
$$;
revoke all on function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid) from public;
grant execute on function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid) to authenticated;

-- ---- read models (security_invoker: the caller's RLS applies) --------------------------------------------------------------
-- Ledger rows with the debit / credit columns of FR-ACC-002. NO running balance and NO outstanding amount: with no charges
-- posted (price is CD-2) a balance would be misleading.
create view public.customer_ledger with (security_invoker = true) as
  select l.id, l.customer_id, l.booking_id, l.entry_type, l.source_type, l.source_id, l.posted_at,
         case when t.side = 'debit'  then l.amount else 0::numeric(14,2) end as debit,
         case when t.side = 'credit' then l.amount else 0::numeric(14,2) end as credit
  from public.ledger_entries l join public.ledger_entry_types t on t.entry_type = l.entry_type;

create view public.customer_ledger_totals with (security_invoker = true) as
  select customer_id, count(*)::integer as entry_count, sum(debit)::numeric(14,2) as total_debit, sum(credit)::numeric(14,2) as total_credit
  from public.customer_ledger group by customer_id;

-- "Paid so far" per booking (a fact about recorded payments; it is NOT an outstanding balance).
create view public.booking_payment_totals with (security_invoker = true) as
  select booking_id, count(*)::integer as payment_count, sum(amount)::numeric(14,2) as total_paid
  from public.payments group by booking_id;

-- ---- RLS (default deny) and grants -------------------------------------------------------------------------------------
alter table public.payments enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.ledger_entry_types enable row level security;

create policy payments_select on public.payments for select to authenticated
  using (app.has_permission('accounts', 'view') and app.customer_in_accounts_scope(customer_id));
create policy ledger_entries_select on public.ledger_entries for select to authenticated
  using (app.has_permission('accounts', 'view') and app.customer_in_accounts_scope(customer_id));
create policy ledger_entry_types_select on public.ledger_entry_types for select to authenticated
  using (app.has_permission('accounts', 'view'));

-- SELECT only. No INSERT / UPDATE / DELETE privilege (nor policy) for end users: money is recorded ONLY by rpc_record_payment.
grant select on public.payments, public.ledger_entries, public.ledger_entry_types to authenticated;
grant select on public.customer_ledger, public.customer_ledger_totals, public.booking_payment_totals to authenticated;

-- The `accounts` permission module (Table 9 "Accounts / Money Receipts") now ships. Role grants were seeded in Week 1.
update public.permission_modules set released = true where key = 'accounts';
